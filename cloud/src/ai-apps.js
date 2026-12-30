// TrivediAI app connections (Dec 20 2026): "Connecting your other apps to TrivediAI".
// In trivedipos.com/ai the AI can LOOK THINGS UP in the person's own apps, read only, as the signed-in person and only where that login already has access:
//   Hotel Desk  (hotel_numbers, hotel_stays)  the hotels this person's Hotel Desk login can open (same e-mail), with the role they have at that hotel
//   Store POS   (store_sales)                  the daily totals the store PC sends, for stores this person owns / manages / may see reports for
//   Back Office (office_payouts)               cash paid out, expenses and cash on hand for the places this person may open
// Ledger Desk is NOT connected: its books are locked in the browser with the person's password, so this server cannot read them.
// (Dec 30 2026: the AI can ask the person's own open Ledger Desk tab one plain question, and the person presses Send first: ai-books.js. Still nothing here reads books.)
//
// How a question round-trips (same path as /api/tai/part for the other tools): the Mac's model asks for a tool -> the Mac's answer says "ask": {n, tool, args}
// -> the page polls /api/tai/part -> THIS file runs the lookup with the person's own rights (never a public HTTP call with their cookie) -> the short text result
// goes back to the Mac (RPC ai_tool) -> the model writes the answer. The page gets a small "src" chip ("From Hotel Desk · Evansville Inn & Suites").
// Dec 2026: the person's own Gmail / other mailbox and calendar are two more "apps" (mail_*, calendar_*; ai-connect.js).
// Hard limits: read only, only apps the login has switched on (appOn), only places that login can open, short plain text (a few KB), never a card number,
// an ID, a phone number, an e-mail or a password (hotel-assist.js lookup blanks long digit runs and only sends the fields named there).
import { appOn } from './accounts.js';
import { boUser } from './office.js';
import { BOOKS_TOOL, BOOKS_NA } from './ai-books.js';   // Dec 30 2026
import { connected, connLookup, CONNECT_APPS, CONNECT_TOOLS } from './ai-connect.js';   // the person's own Gmail / calendar (read only)

export const APP_NAMES = { hotel: 'Hotel Desk', pos: 'Store POS', office: 'Back Office' };
export const TOOL_APP = { hotel_numbers: 'hotel', hotel_stays: 'hotel', store_sales: 'pos', office_payouts: 'office' };
export const MAX_LOOKUPS = 4;   // per answer
const CARDISH = /(?:\d[ -]?){13,19}/g;
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d + 'T00:00:00Z'));
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const money = c => (c < 0 ? '-' : '') + '$' + (Math.abs(Number(c) || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dollars = v => money(Math.round((Number(v) || 0) * 100));
const norm = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const clean = s => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').replace(CARDISH, '[removed]').replace(/\s+/g, ' ').trim();
const fail = msg => ({ ok: false, text: msg });

function range(a, need = true) {
  let from = String(a.from || a.date || '').trim(), to = String(a.to || a.date || from).trim();
  if (!from && !need) return { from: '', to: '' };
  if (!isDay(from) || !isDay(to)) return { error: 'Give the dates like 2026-12-19 (from and to). Work them out from today\'s date.' };
  if (to < from) [from, to] = [to, from];
  if (Date.parse(to) - Date.parse(from) > 400 * 864e5) return { error: 'That is more than a year. Ask for a shorter time.' };
  return { from, to };
}
const said = r => (r.from === r.to ? r.from : r.from + ' to ' + r.to);

// Which place did the person mean? One place -> that one. Otherwise match the name; if it is not clear, say which ones there are.
function pick(list, wanted, what) {
  if (!list.length) return { error: 'You have no ' + what + ' I can open.' };
  const w = norm(wanted);
  if (!w) return list.length === 1 ? { place: list[0] } : { error: 'Which ' + what + '? You can open: ' + list.map(x => x.name).join('; ') + '.' };
  let m = list.filter(x => norm(x.name) === w);
  if (!m.length) m = list.filter(x => norm(x.name).includes(w) || w.includes(norm(x.name)));
  if (m.length === 1) return { place: m[0] };
  if (m.length > 1) return { error: 'More than one ' + what + ' fits "' + clean(wanted).slice(0, 40) + '": ' + m.map(x => x.name).join('; ') + '. Which one?' };
  return { error: 'You cannot open a ' + what + ' called "' + clean(wanted).slice(0, 40) + '". You can open: ' + list.map(x => x.name).join('; ') + '.' };
}

/* ---------- what this login can look at ---------- */
async function boCall(L, me, H, path, qs) {
  try { const r = await boUser(L, new Request('https://trivedipos.com' + path + (qs || '')), path, me, H); if (!r) return null; return { status: r.status, json: await r.json() }; }
  catch (e) { return null; }
}
export async function access(L, me, H) {   // { hotel: [{id,name,role}], pos: [{id,name,role}], office: [{id,name}] }
  const out = { hotel: [], pos: [], office: [] };
  const email = String(me.email || (String(me.username || '').includes('@') ? me.username : '')).trim().toLowerCase();
  if (appOn(me, 'hotel') && email) {
    try {
      const d = await L.env.HOTEL.get(L.env.HOTEL.idFromName('directory')).fetch(new Request('https://trivedipos.com/hotel/api/internal/access?email=' + encodeURIComponent(email), { headers: { 'x-hd-kind': 'dir', 'x-hd-internal': '1' } }));
      if (d.ok) out.hotel = ((await d.json()).hotels || []).filter(h => h && h.id && h.status === 'active' && !['hk', 'hks'].includes(h.role) && !(h.private && !h.aiOk)).slice(0, 20).map(h => ({ id: String(h.id), name: clean(h.name).slice(0, 80), role: String(h.role || '') }));
    } catch (e) { /* Hotel Desk did not answer: no hotels this time */ }
  }
  if (appOn(me, 'pos')) {
    try { out.pos = L.rows("SELECT m.store_id id, m.role role, s.name name FROM store_members m JOIN stores s ON s.id=m.store_id WHERE m.user=? AND m.role IN ('owner','manager','reports') ORDER BY s.name LIMIT 20", me.username).map(x => ({ id: String(x.id), name: clean(x.name).slice(0, 80), role: x.role })); } catch (e) { /* none */ }
  }
  const bo = await boCall(L, me, H, '/api/bo/me');   // the Back Office decides itself who may open which place (owner: all, a manager: the ones they were added to)
  if (bo && bo.status === 200) out.office = ((bo.json || {}).places || []).filter(x => x && x.active !== false).slice(0, 20).map(x => ({ id: String(x.id), name: clean(x.name).slice(0, 80) }));
  return out;
}
// What the page shows in "Your apps": names only, no ids. Cached for a minute per person (the page asks once when it opens).
export async function appsList(L, me, H) {
  const c = (L.aiAppsCache = L.aiAppsCache || new Map()), hit = c.get(me.username), now = H.now();
  if (hit && now - hit.at < 60e3) return hit.v;
  const a = await access(L, me, H), v = Object.keys(APP_NAMES).filter(k => a[k].length).map(k => ({ id: k, name: APP_NAMES[k], places: a[k].map(x => x.name) }));
  if (c.size > 300) c.clear();
  c.set(me.username, { at: now, v }); return v;
}
// What the Mac is told at the start of a question: only apps the login really has AND the person left switched on (the page's list is only ever narrowed, never trusted).
export async function allowedFor(L, me, H, wanted) {   // -> { apps: ['hotel',...], places: { hotel: [names], ... } }
  const want = new Set((Array.isArray(wanted) ? wanted : []).map(String)), have = await appsList(L, me, H), out = { apps: [], places: {} };
  for (const a of have) if (want.has(a.id)) { out.apps.push(a.id); out.places[a.id] = a.places.slice(0, 8); }
  for (const [id, names] of Object.entries(connected(L, me.username))) if (want.has(id)) { out.apps.push(id); out.places[id] = names; }   // connected = the person said yes; never cached
  return out;
}

/* ---------- the lookups ---------- */
async function hotelLookup(L, me, H, tool, a) {
  const acc = (await access(L, me, H)).hotel, p = pick(acc, a.hotel, 'hotel'); if (p.error) return fail(p.error);
  const h = p.place, email = String(me.email || me.username || '').toLowerCase();
  const ask = async (t, params) => {
    const r = await L.env.HOTEL.get(L.env.HOTEL.idFromName('h:' + h.id)).fetch(new Request('https://trivedipos.com/hotel/api/aiq', { method: 'POST', headers: { 'x-hd-kind': 'aiq', 'x-hd-internal': '1', 'content-type': 'application/json' }, body: JSON.stringify({ tool: t, params, user: { username: email, role: h.role, name: clean(me.name || '').slice(0, 80) } }) }));
    let j = {}; try { j = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, json: j };
  };
  let r, what;
  if (tool === 'hotel_numbers') {
    const dr = range(a, false); if (dr.error) return fail(dr.error);
    r = await ask('hotel_numbers', dr.from ? { from: dr.from, to: dr.to } : {}); what = 'hotel numbers';
  } else {
    const kind = String(a.kind || '').toLowerCase().replace(/[^a-z_]/g, ''), date = isDay(a.date) ? a.date : '';
    if (['arrivals', 'departures', 'in_house'].includes(kind)) { r = await ask('day_list', { kind, date }); what = kind.replace('_', ' '); }
    else if (kind === 'balances') { r = await ask('balances', { scope: 'in_house' }); what = 'balances'; }
    else if (kind === 'room') {
      const room = clean(a.room).slice(0, 10); if (!room) return fail('Which room number?');
      r = await ask('find_stays', { room, status: 'in_house' }); what = 'room ' + room;
      if (r.status === 200 && r.json.total === 0) r = await ask('find_stays', { room, status: 'any' });   // nobody in the room now: the latest stays there
    } else if (kind === 'guest') {
      const guest = clean(a.guest).slice(0, 60); if (guest.length < 2) return fail('Whose name?');
      r = await ask('find_stays', { guest, status: 'any' }); what = 'guest search';
    } else return fail('kind must be one of: arrivals, departures, in_house, room, guest, balances.');
  }
  if (r.status !== 200 || !r.json.ok) return fail(clean((r.json && r.json.error) || 'Hotel Desk did not answer.').slice(0, 200));
  return { ok: true, text: 'Hotel Desk · ' + h.name + ' (business day numbers follow the hotel\'s own night audit)\n' + String(r.json.text || '').replace(/[\u0000-\u0009\u000b-\u001f<>]/g, ' ').replace(CARDISH, '[removed]').slice(0, 5000), src: { app: 'hotel', name: APP_NAMES.hotel, place: h.name, what } };
}

async function posLookup(L, me, H, a) {
  const acc = (await access(L, me, H)).pos, p = pick(acc, a.store, 'store'); if (p.error) return fail(p.error);
  const dr = range(a); if (dr.error) return fail(dr.error);
  const s = p.place, days = L.rows('SELECT day, data FROM pos_daily WHERE store_id=? AND day>=? AND day<=? ORDER BY day', s.id, dr.from, dr.to).map(r => { try { return JSON.parse(r.data); } catch (e) { return null; } }).filter(Boolean);
  const st = L.one('SELECT seen FROM stores WHERE id=?', s.id) || {}, seen = st.seen ? new Date(st.seen).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'never';
  const lines = ['Store POS · ' + s.name + ' · ' + said(dr) + ' (the store PC sends its daily totals about once an hour; last contact ' + seen + ')'];
  if (!days.length) lines.push('The register has sent no totals for those days yet.');
  else {
    const t = { sales: 0, amount: 0, refunds: 0, refundAmt: 0, tax: 0, discount: 0 }, pay = {}, top = new Map(), have = new Set(days.map(d => d.day));
    for (const d of days) { for (const k of Object.keys(t)) t[k] += Number(d[k]) || 0; for (const [k, v] of Object.entries(d.pay || {})) pay[k] = (pay[k] || 0) + (Number(v) || 0); for (const x of d.top || []) { const o = top.get(x.name) || { qty: 0, net: 0 }; o.qty += Number(x.qty) || 0; o.net += Number(x.net) || 0; top.set(x.name, o); } }
    lines.push('Totals for ' + days.length + (days.length === 1 ? ' day' : ' days') + ': ' + t.sales + ' sales, ' + dollars(t.amount) + ' taken, tax ' + dollars(t.tax) + ', discounts ' + dollars(t.discount) + ', ' + t.refunds + ' refunds (' + dollars(t.refundAmt) + ').');
    const pk = Object.entries(pay).filter(([, v]) => v); if (pk.length) lines.push('Paid by: ' + pk.map(([k, v]) => clean(k) + ' ' + dollars(v)).join(', ') + '.');
    const tp = [...top.entries()].sort((x, y) => y[1].qty - x[1].qty).slice(0, 5); if (tp.length) lines.push('Best sellers: ' + tp.map(([n, v]) => clean(n) + ' (' + v.qty + ' sold, ' + dollars(v.net) + ')').join('; ') + '.' + (days.length > 1 ? ' (Each day lists its own top 10, so this is a partial ranking.)' : ''));
    if (days.length > 1 && days.length <= 14) for (const d of days) lines.push('- ' + d.day + ': ' + d.sales + ' sales, ' + dollars(d.amount));
    const miss = []; for (let d = dr.from; d <= dr.to && miss.length < 15; d = addDays(d, 1)) if (!have.has(d)) miss.push(d);
    if (miss.length && Date.parse(dr.to) - Date.parse(dr.from) <= 31 * 864e5) lines.push('No totals received for: ' + miss.join(', ') + ' (the store may have been closed, or the register has not sent them).');
  }
  return { ok: true, text: lines.join('\n').slice(0, 5000), src: { app: 'pos', name: APP_NAMES.pos, place: s.name, what: 'sales ' + said(dr) } };
}

async function officeLookup(L, me, H, a) {
  const acc = (await access(L, me, H)).office, p = pick(acc, a.place || a.hotel, 'Back Office hotel'); if (p.error) return fail(p.error);
  const dr = range(a); if (dr.error) return fail(dr.error);
  const r = await boCall(L, me, H, '/api/bo/book', '?place=' + encodeURIComponent(p.place.id) + '&from=' + dr.from + '&to=' + dr.to);
  if (!r || r.status !== 200) return fail(clean((r && r.json && r.json.error) || 'The Back Office did not answer.').slice(0, 200));
  const b = r.json, t = b.totals || {}, lines = ['Back Office · ' + p.place.name + ' · ' + said({ from: b.from, to: b.to })];
  lines.push('Cash paid to people: ' + money(t.people) + '. Other cash expenses: ' + money(t.expense) + '. Cash taken to the bank: ' + money(t.bank) + '. Employee checks cashed: ' + money(t.empcheck) + '.');
  lines.push('Taken in at the hotel (from Hotel Desk): cash ' + money(t.cash) + ', checks ' + money(t.check) + ', cards ' + money(t.card) + '.' + (b.hotelError ? ' (Hotel Desk numbers are missing: ' + clean(b.hotelError).slice(0, 80) + '.)' : ''));
  lines.push('Cash that should be on hand: ' + money(b.opening) + ' at the start of the period, ' + money(b.closing) + ' at the end.');
  const ent = (b.entries || []).filter(e => !e.void);
  for (const kind of ['people', 'expense']) { const list = ent.filter(e => e.kind === kind).slice(-20); if (list.length) { lines.push(kind === 'people' ? 'Paid to people:' : 'Other expenses:'); for (const e of list) lines.push('- ' + e.day + ' ' + (clean(e.payee) || '(no name)') + (kind === 'expense' && e.cat ? ' (' + clean(e.cat) + ')' : '') + ' ' + money(e.amount)); } }
  return { ok: true, text: lines.join('\n').slice(0, 5000), src: { app: 'office', name: APP_NAMES.office, place: p.place.name, what: 'cash ' + said({ from: b.from, to: b.to }) } };
}

// One lookup for the person who asked. `enabled` = the apps the page left switched on for this question (stored when the question was asked).
export async function runLookup(L, me, H, enabled, tool, args, tz, draft, act) {
  if (tool === BOOKS_TOOL) return fail(BOOKS_NA.closed);   // Dec 30 2026: only the person's page can answer for their books, never this server (and never a scheduled task)
  const app = TOOL_APP[tool] || CONNECT_TOOLS[tool];
  if (!app) return fail('That lookup does not exist.');
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  if (!(enabled || []).includes(app)) return fail((APP_NAMES[app] || CONNECT_APPS[app]) + ' is switched off for TrivediAI in this chat. Tell the person they can switch it on under Plugins.');
  if ((app === 'hotel' && !appOn(me, 'hotel')) || (app === 'pos' && !appOn(me, 'pos'))) return fail(APP_NAMES[app] + ' is not turned on for this login.');
  const t = H.now(), hits = (L.aiAppHits = L.aiAppHits || new Map()), mine = (hits.get(me.username) || []).filter(x => x > t - 60e3);
  if (mine.length >= 30) return fail('Too many lookups this minute. Wait a moment.');
  mine.push(t); hits.set(me.username, mine); if (hits.size > 300) hits.clear();
  try {
    const r = CONNECT_TOOLS[tool] ? await connLookup(L, me, tool, a, tz, H.now(), draft, act === true) : tool === 'store_sales' ? await posLookup(L, me, H, a) : tool === 'office_payouts' ? await officeLookup(L, me, H, a) : await hotelLookup(L, me, H, tool, a);
    return r.ok ? { ...r, text: r.text.replace(CARDISH, '[removed]') } : r;
  } catch (e) { return fail('The lookup did not work just now.'); }
}
