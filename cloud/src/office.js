// Back Office (trivedipos.com/office): the owner's own cash accounting per hotel. Started Dec 14 2026. NOT part of Hotel Desk: front desk staff never see it.
// Per place (a hotel): money IN is read from Hotel Desk (cash, checks, cards per business day, numbers only, hotel-money.js); money OUT is typed here:
//   people  = cash paid to people        expense = other cash expenses        bank = cash taken to the bank
// Cash that should be on hand = opening cash + Hotel Desk cash - people - expenses - bank - employee checks cashed (owner, Dec 18 2026: we cash staff
// paychecks from the drawer; the cash goes down and the check is kept, shown in its own column, never mixed with guest checks). (Checks and cards are shown, not counted as cash on hand.)
// Runs inside the Ledger object (Trivedi sign-in). Who: the site owner (admin) sets up places and managers; a manager sees and adds only for their places.
// All money is whole cents. An entry is never deleted: "void" keeps it with who and why.
// Tables: bo_place, bo_member, bo_entry.
import { boAsk } from './office-ask.js';
import { voiceRoute, onceSeen, onceDone } from './ask-kit.js';
import { storesFor, storeMoney } from './office-store.js';
export function boInit(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS bo_place(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, hotel TEXT NOT NULL DEFAULT '', data TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS bo_member(place INTEGER NOT NULL, user TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(place, user));
    CREATE TABLE IF NOT EXISTS bo_entry(id INTEGER PRIMARY KEY AUTOINCREMENT, place INTEGER NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, payee TEXT, cat TEXT, amount INTEGER NOT NULL, note TEXT, by TEXT, at INTEGER NOT NULL, void INTEGER NOT NULL DEFAULT 0, voidBy TEXT, voidWhy TEXT);
    CREATE INDEX IF NOT EXISTS bo_entry_p ON bo_entry(place, day);
    CREATE TABLE IF NOT EXISTS bo_gdep(id INTEGER PRIMARY KEY AUTOINCREMENT, place INTEGER NOT NULL, day TEXT NOT NULL, amount INTEGER NOT NULL, ref TEXT, by TEXT, at INTEGER NOT NULL, void INTEGER NOT NULL DEFAULT 0, voidBy TEXT, voidWhy TEXT);
    CREATE INDEX IF NOT EXISTS bo_gdep_p ON bo_gdep(place, day)`);
}
export const KINDS = [['people', 'Cash paid to people'], ['expense', 'Other cash expense'], ['bank', 'Cash taken to the bank'], ['empcheck', 'Employee check cashed'], ['empdep', 'Employee checks taken to the bank']];
// empdep (owner, Dec 18 2026): the cashed employee checks deposited AS CHECKS. Cash on hand does not change; it only lowers the employee checks still held.
export const CATS = ['Supplies', 'Repairs', 'Gas', 'Food', 'Utilities', 'Laundry', 'Office', 'Other'];
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d));
const cents = v => { const n = Math.round(Number(String(v == null ? '' : v).replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) ? n : NaN; };
const parse = s => { try { return JSON.parse(s || '{}') || {}; } catch (e) { return {}; } };
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// A private hotel (hotel-private.js) is never read by the Back Office, even one typed by hand or linked before. No answer = no.
const PRIVATE_HOTEL = 'This hotel is private, so the Back Office cannot read it.';
async function isPrivateHotel(L, hotel) {
  try { const r = await L.env.HOTEL.get(L.env.HOTEL.idFromName('directory')).fetch(new Request('https://trivedipos.com/hotel/api/internal/lookup?id=' + encodeURIComponent(hotel), { headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1' } })); if (r.status === 404) return false; if (!r.ok) return true; return !!(((await r.json()).hotel) || {}).private; }
  catch (e) { return true; }
}
async function hotelMoney(L, hotel, from, to) {   // { days: [...], name, bdate } or { error }
  if (!hotel) return { days: [], name: '', bdate: '' };
  if (await isPrivateHotel(L, hotel)) return { days: [], name: '', bdate: '', error: PRIVATE_HOTEL };
  try {
    const r = await L.env.HOTEL.get(L.env.HOTEL.idFromName('h:' + hotel)).fetch(new Request('https://trivedipos.com/hotel/api/money?from=' + from + '&to=' + to, { headers: { 'x-hd-kind': 'money' } }));
    const j = await r.json(); if (!r.ok || !j.ok) return { error: j.error || 'Hotel Desk did not answer.', days: [] }; return j;
  } catch (e) { return { error: 'Hotel Desk could not be reached.', days: [] }; }
}

// The Grocery Cash Drawer feed — a SEPARATE little cash log the front desk keeps (hotel-grocery.js). Never mixed with the hotel money above; it has its own tab here.
async function groceryMoney(L, hotel, from, to) {   // { days:[{day,cents,count,who}], entries:[...], name } or { error }
  if (!hotel) return { days: [], entries: [], name: '' };
  if (await isPrivateHotel(L, hotel)) return { days: [], entries: [], name: '', error: PRIVATE_HOTEL };
  try {
    const r = await L.env.HOTEL.get(L.env.HOTEL.idFromName('h:' + hotel)).fetch(new Request('https://trivedipos.com/hotel/api/grocery?from=' + from + '&to=' + to, { headers: { 'x-hd-kind': 'grocery' } }));
    const g = await r.json(); if (!r.ok || !g.ok) return { error: g.error || 'Hotel Desk did not answer.', days: [], entries: [] }; return g;
  } catch (e) { return { error: 'Hotel Desk could not be reached.', days: [], entries: [] }; }
}

export async function boUser(L, req, p, me, H) {
  if (!p.startsWith('/api/bo/')) return null;
  const j = H.json, url = new URL(req.url), q = k => url.searchParams.get(k), admin = !!me.admin, by = me.username;
  const mine = admin ? L.rows('SELECT * FROM bo_place ORDER BY name') : L.rows('SELECT p.* FROM bo_place p JOIN bo_member m ON m.place=p.id WHERE m.user=? AND p.active=1 ORDER BY p.name', by);
  if (!admin && !mine.length) return j(403, { error: 'The Back Office is not turned on for this login.' });
  const view = pl => { const d = parse(pl.data); return { id: pl.id, name: pl.name, hotel: admin ? pl.hotel : undefined, linked: !!(pl.hotel || d.store), active: !!pl.active, ...d, store: admin ? d.store : undefined, storeBy: undefined, kind: d.store ? 'store' : 'hotel' }; };
  const place = id => mine.find(x => x.id === Number(id));

  if (p === '/api/bo/me' && req.method === 'GET') return j(200, { me: { name: me.name || me.username, admin }, places: mine.map(view), kinds: KINDS, cats: CATS });

  // "✨ Ask" (office-ask.js): it reads through the GET routes below, as this same person
  if (p === '/api/bo/ask/voice') return voiceRoute(L, req, by, H);
  if (p === '/api/bo/ask') {
    const get = async path => { const r = await boUser(L, new Request('https://trivedipos.com/api/bo/' + path), '/api/bo/' + path.split('?')[0], me, H), d = await r.json(); if (!r.ok) throw Object.assign(new Error(d.error), { code: r.status }); return d; };
    return boAsk(L, req, by, H, get);
  }

  /* ---- setup (site owner only) ---- */
  if (p === '/api/bo/hotels' && req.method === 'GET') {
    if (!admin) return j(403, { error: 'Only the owner can do this.' });
    try { const r = await L.env.HOTEL.get(L.env.HOTEL.idFromName('directory')).fetch(new Request('https://trivedipos.com/hotel/api/internal/hotels', { headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1' } })); return j(200, { hotels: ((await r.json()).hotels || []).filter(h => !h.private).map(h => ({ id: h.id, name: h.name })) }); }
    catch (e) { return j(200, { hotels: [], error: 'Hotel Desk could not be reached.' }); }
  }
  if (p === '/api/bo/stores' && req.method === 'GET') {   // Store POS stores the owner may link: only ones he is an owner or manager of (office-store.js)
    if (!admin) return j(403, { error: 'Only the owner can do this.' });
    return j(200, { stores: storesFor(L, by) });
  }
  if (p === '/api/bo/place' && req.method === 'POST') {
    if (!admin) return j(403, { error: 'Only the owner can do this.' });
    const b = await H.jbody(4000), name = clip(b.name, 60), hotel = clip(b.hotel, 40).replace(/[^A-Za-z0-9_-]/g, ''); if (name.length < 2) return j(400, { error: 'Type a name.' });
    const openDay = isDay(b.openDay) ? b.openDay : '', openCash = b.openCash === '' || b.openCash == null ? 0 : cents(b.openCash);
    if (!openDay) return j(400, { error: 'Pick the day the cash count starts.' }); if (Number.isNaN(openCash) || Math.abs(openCash) > 1e9) return j(400, { error: 'Check the starting cash.' });
    const store = clip(b.store, 60); if (store && hotel) return j(400, { error: 'Pick a hotel or a store, not both.' });
    if (store && !storesFor(L, by).some(x => x.id === store)) return j(403, { error: 'You can only add a store you are an owner or manager of.' });
    const data = JSON.stringify(store ? { openDay, openCash, store, storeBy: by } : { openDay, openCash });
    if (hotel && await isPrivateHotel(L, hotel)) return j(403, { error: PRIVATE_HOTEL });
    if (b.id) { if (!place(b.id)) return j(404, { error: 'Not found.' }); L.sql.exec('UPDATE bo_place SET name=?, hotel=?, data=?, active=? WHERE id=?', name, hotel, data, b.active === false ? 0 : 1, Number(b.id)); }
    else L.sql.exec('INSERT INTO bo_place(name,hotel,data) VALUES(?,?,?)', name, hotel, data);
    return j(200, { ok: true });
  }
  if (p === '/api/bo/members' && req.method === 'GET') {
    if (!admin) return j(403, { error: 'Only the owner can do this.' });
    return j(200, { members: L.rows('SELECT place, user FROM bo_member ORDER BY place, user').map(m => { const u = L.findUser(m.user); return { place: m.place, user: m.user, name: u ? u.name || u.username : m.user, email: u ? u.email || '' : '' }; }) });
  }
  if (p === '/api/bo/member' && req.method === 'POST') {
    if (!admin) return j(403, { error: 'Only the owner can do this.' });
    const b = await H.jbody(2000), pl = place(b.place), id = clip(b.user, 120); if (!pl) return j(404, { error: 'Pick the hotel.' });
    let u = L.findUser(id); if (!u && id.includes('@')) { const list = L.usersWithEmail(id); if (list.length === 1) u = list[0]; }
    if (!u) return j(404, { error: 'No Trivedi account with that email. They sign up at trivedipos.com first.' });
    if (b.remove) L.sql.exec('DELETE FROM bo_member WHERE place=? AND user=?', pl.id, u.username);
    else L.sql.exec('INSERT OR IGNORE INTO bo_member(place,user,at) VALUES(?,?,?)', pl.id, u.username, Date.now());
    return j(200, { ok: true });
  }

  /* ---- money out ---- */
  if (p === '/api/bo/entry' && req.method === 'POST') {
    const b = await H.jbody(4000), pl = place(b.place); if (!pl || !pl.active) return j(404, { error: 'Pick the hotel.' });
    const again = onceSeen(L, by, b.ask); if (again) return j(200, again);   // Yes pressed twice on an Ask card
    const kind = String(b.kind || ''), amount = cents(b.amount), day = b.day, d = parse(pl.data);
    if (!KINDS.some(k => k[0] === kind)) return j(400, { error: 'Pick what kind of money out this is.' });
    if (!isDay(day)) return j(400, { error: 'Pick the date.' }); if (day < d.openDay) return j(400, { error: 'That date is before the cash count started (' + d.openDay + ').' });
    if (day > addDays(new Date().toISOString().slice(0, 10), 1)) return j(400, { error: 'That date is in the future.' });
    if (!(amount > 0) || amount > 1e8) return j(400, { error: 'Type the amount.' });
    const payee = clip(b.payee, 60), cat = kind === 'expense' ? (CATS.includes(b.cat) ? b.cat : 'Other') : '';
    if (kind === 'people' && payee.length < 2) return j(400, { error: 'Type who was paid.' });
    if (kind === 'empcheck' && payee.length < 2) return j(400, { error: 'Type the employee whose check was cashed.' });
    L.sql.exec('INSERT INTO bo_entry(place,day,kind,payee,cat,amount,note,by,at) VALUES(?,?,?,?,?,?,?,?,?)', pl.id, day, kind, payee, cat, amount, clip(b.note, 200), by, Date.now());
    return j(200, onceDone(L, by, b.ask, { ok: true, id: L.one('SELECT MAX(id) id FROM bo_entry WHERE place=?', pl.id).id }));
  }
  if (p === '/api/bo/entry/void' && req.method === 'POST') {
    const b = await H.jbody(2000), e = L.one('SELECT * FROM bo_entry WHERE id=?', Number(b.id)); if (!e || !place(e.place)) return j(404, { error: 'Not found.' });
    if (e.void) return j(400, { error: 'Already removed.' }); if (!admin && e.by !== by) return j(403, { error: 'Only the owner or the person who typed it can remove it.' });
    const why = clip(b.reason, 120); if (why.length < 3) return j(400, { error: 'Type why it is removed.' });
    L.sql.exec('UPDATE bo_entry SET void=1, voidBy=?, voidWhy=? WHERE id=?', by, why, e.id); return j(200, { ok: true });
  }

  /* ---- the cash book: one line per day ---- */
  if (p === '/api/bo/book' && req.method === 'GET') {
    const pl = place(q('place')); if (!pl) return j(404, { error: 'Pick the hotel.' });
    const d = parse(pl.data), from0 = q('from'), to = q('to'); if (!isDay(from0) || !isDay(to) || to < from0) return j(400, { error: 'Check the dates.' });
    if (Date.parse(to) - Date.parse(from0) > 800 * 864e5) return j(400, { error: 'Pick at most two years.' });
    const from = from0 < d.openDay ? d.openDay : from0, hm = d.store ? storeMoney(L, d.store, d.storeBy, d.openDay, to) : await hotelMoney(L, pl.hotel, d.openDay, to), byDay = new Map(hm.days.map(x => [x.day, x]));
    const out = (a, b2) => Object.fromEntries(L.rows('SELECT kind, SUM(amount) t FROM bo_entry WHERE place=? AND void=0 AND day>=? AND day<=? GROUP BY kind', pl.id, a, b2).map(r => [r.kind, r.t]));
    let cash = d.openCash || 0;
    if (from > d.openDay) { const before = addDays(from, -1), o = out(d.openDay, before); cash += hm.days.filter(x => x.day <= before).reduce((s, x) => s + x.cash - (x.regout || 0), 0) - (o.people || 0) - (o.expense || 0) - (o.bank || 0) - (o.empcheck || 0); }
    let held = 0; if (from > d.openDay) { const o2 = out(d.openDay, addDays(from, -1)); held = (o2.empcheck || 0) - (o2.empdep || 0); }
    const opening = cash, ent = L.rows('SELECT * FROM bo_entry WHERE place=? AND day>=? AND day<=? ORDER BY day, id', pl.id, from, to), days = [], codes = {};
    const tot = { cash: 0, check: 0, card: 0, other: 0, people: 0, expense: 0, bank: 0, empcheck: 0, empdep: 0, ...(d.store ? { sales: 0, count: 0, regout: 0 } : {}) };   // sales, count, regout: Store POS places only
    for (let day = from; day <= to; day = addDays(day, 1)) {
      const h = byDay.get(day) || { cash: 0, check: 0, card: 0, other: 0, codes: {} }, r = { day, cash: h.cash, check: h.check, card: h.card, other: h.other, people: 0, expense: 0, bank: 0, empcheck: 0, empdep: 0, ...(d.store ? { sales: h.sales || 0, count: h.count || 0, regout: h.regout || 0, rough: h.rough || undefined } : {}), who: h.who || [] };
      for (const e of ent) if (e.day === day && !e.void) r[e.kind] += e.amount;
      for (const [k, v] of Object.entries(h.codes || {})) codes[k] = (codes[k] || 0) + v;
      cash += r.cash - (r.regout || 0) - r.people - r.expense - r.bank - r.empcheck; held += r.empcheck - r.empdep; r.left = cash; for (const k of Object.keys(tot)) tot[k] += r[k]; days.push(r);
    }
    return j(200, { place: view(pl), from, to, opening, closing: cash, empHeld: held, days, totals: tot, codes, hotelName: hm.name || '', hotelDay: hm.bdate || '', hotelError: hm.error || '', storeSeen: d.store ? hm.seen || 0 : undefined,
      entries: ent.map(e => ({ id: e.id, day: e.day, kind: e.kind, payee: e.payee, cat: e.cat, amount: e.amount, note: e.note, by: e.by, void: !!e.void, voidBy: e.voidBy, voidWhy: e.voidWhy, mine: e.by === by })),
      payees: L.rows("SELECT DISTINCT payee FROM bo_entry WHERE place=? AND kind IN ('people','empcheck') AND void=0 AND payee<>'' ORDER BY payee LIMIT 200", pl.id).map(x => x.payee) });
  }
  /* ---- grocery cash drawer: its OWN tab, never merged with the hotel cash book above ---- */
  if (p === '/api/bo/grocery' && req.method === 'GET') {
    const pl = place(q('place')); if (!pl) return j(404, { error: 'Pick the hotel.' });
    const from = q('from'), to = q('to'); if (!isDay(from) || !isDay(to) || to < from) return j(400, { error: 'Check the dates.' });
    if (Date.parse(to) - Date.parse(from) > 800 * 864e5) return j(400, { error: 'Pick at most two years.' });
    if (!pl.hotel) return j(200, { place: view(pl), from, to, linked: false, days: [], total: 0, count: 0, entries: [], hotelError: parse(pl.data).store ? 'A store has no grocery drawer.' : 'This place is not linked to a hotel yet.' });
    const gm = await groceryMoney(L, pl.hotel, from, to), gdays = gm.days || [];
    return j(200, { place: view(pl), from, to, linked: true, days: gdays, total: gdays.reduce((s, d) => s + d.cents, 0), count: gdays.reduce((s, d) => s + d.count, 0), entries: gm.entries || [], hotelName: gm.name || '', hotelError: gm.error || '' });
  }
  /* ---- grocery bank deposits + grocery safe (its OWN safe, separate from the hotel safe) ---- */
  // The grocery safe = all grocery cash collected (from Hotel Desk, read-only) minus the grocery deposits typed here. Whatever is not deposited stays in the grocery safe and carries over, exactly like the hotel safe but kept apart.
  if (p === '/api/bo/gdeposit' && req.method === 'POST') {
    const b = await H.jbody(4000), pl = place(b.place); if (!pl || !pl.active) return j(404, { error: 'Pick the hotel.' });
    const amount = cents(b.amount), day = b.day, d = parse(pl.data);
    if (!isDay(day)) return j(400, { error: 'Pick the date.' });
    if (d.openDay && day < d.openDay) return j(400, { error: 'That date is before the cash count started (' + d.openDay + ').' });
    if (day > addDays(new Date().toISOString().slice(0, 10), 1)) return j(400, { error: 'That date is in the future.' });
    if (!(amount > 0) || amount > 1e8) return j(400, { error: 'Type the amount taken to the bank.' });
    L.sql.exec('INSERT INTO bo_gdep(place,day,amount,ref,by,at) VALUES(?,?,?,?,?,?)', pl.id, day, amount, clip(b.ref, 60), by, Date.now());
    return j(200, { ok: true });
  }
  if (p === '/api/bo/gdeposit/void' && req.method === 'POST') {
    const b = await H.jbody(2000), e = L.one('SELECT * FROM bo_gdep WHERE id=?', Number(b.id)); if (!e || !place(e.place)) return j(404, { error: 'Not found.' });
    if (e.void) return j(400, { error: 'Already removed.' }); if (!admin && e.by !== by) return j(403, { error: 'Only the owner or the person who typed it can remove it.' });
    const why = clip(b.reason, 120); if (why.length < 3) return j(400, { error: 'Type why it is removed.' });
    L.sql.exec('UPDATE bo_gdep SET void=1, voidBy=?, voidWhy=? WHERE id=?', by, why, e.id); return j(200, { ok: true });
  }
  if (p === '/api/bo/gsafe' && req.method === 'GET') {
    const pl = place(q('place')); if (!pl) return j(404, { error: 'Pick the hotel.' });
    const d = parse(pl.data), from0 = q('from'), to = q('to'); if (!isDay(from0) || !isDay(to) || to < from0) return j(400, { error: 'Check the dates.' });
    if (Date.parse(to) - Date.parse(from0) > 800 * 864e5) return j(400, { error: 'Pick at most two years.' });
    if (!pl.hotel) return j(200, { place: view(pl), from: from0, to, linked: false, opening: 0, safeNow: 0, days: [], deposits: [], hotelError: 'This place is not linked to a hotel yet.' });
    const gstart = d.openDay || '2000-01-01', start = gstart < from0 ? gstart : from0;
    const gm = await groceryMoney(L, pl.hotel, start, to), colByDay = new Map((gm.days || []).map(x => [x.day, x.cents]));
    const depByDay = {}; for (const e of L.rows('SELECT day, SUM(amount) t FROM bo_gdep WHERE place=? AND void=0 AND day<=? GROUP BY day', pl.id, to)) depByDay[e.day] = e.t;
    let safe = 0, opening = 0; const days = [];
    for (let day = start; day <= to; day = addDays(day, 1)) { const cin = colByDay.get(day) || 0, dep = depByDay[day] || 0; if (day === from0) opening = safe; safe += cin - dep; if (day >= from0 && day <= to) days.push({ day, in: cin, out: 0, deposited: dep, left: safe }); }
    const deposits = L.rows('SELECT * FROM bo_gdep WHERE place=? AND day>=? AND day<=? ORDER BY day DESC, id DESC', pl.id, from0, to).map(e => ({ id: e.id, day: e.day, amount: e.amount, ref: e.ref || '', by: e.by, void: !!e.void, voidBy: e.voidBy, voidWhy: e.voidWhy, mine: e.by === by }));
    return j(200, { place: view(pl), from: from0, to, linked: true, opening, safeNow: safe, days, deposits, hotelName: gm.name || '', hotelError: gm.error || '' });
  }
  return j(404, { error: 'Not found' });
}
