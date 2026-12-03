// The shared Do Not Rent list (Dec 2026).
// One list for all hotels of the same owner (hotels whose ownerEmail is the same). It is kept in ONE place: the directory object
// (hotel-dir.js, table d_dnr, one row per entry, tagged with the owner). Each hotel object keeps a copy for at most 60 seconds
// (core.dnrGroup) because the hotel rules (hotel-core.js) run without waiting. Anything that can raise a Do Not Rent warning, and every add / remove,
// asks the directory for a fresh copy first. A hotel with no owner group keeps using its own old `dnr` table.
// This file is the glue: the entry rules, the matching, who may remove, and the two async helpers used by hotel.js (and by the test site).
export const DNR_CATEGORIES = ['Non-payment', 'Damage', 'Theft', 'Violence or threats', 'Smoking', 'Too many people', 'Other'];
export const DNR_TTL = 60000;
const FRESH_OPS = new Set(['resSave', 'walkIn', 'checkIn', 'aiCheckIn', 'groupImport', 'dnrAdd', 'dnrRemove']);   // these may warn or change the list: always ask for a fresh copy
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const idn = x => String(x || '').replace(/[^a-z0-9]/gi, '').toLowerCase(), nm = x => String(x || '').trim().toLowerCase();
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }

// A new entry from what the desk typed. `who` = { name, email, hotelId, hotelName }.
export function dnrClean(a, who, bdate, at) {
  const e = { last: clip(a.last, 60), first: clip(a.first, 60), guestId: clip(a.guestId, 40), dob: clip(a.dob, 10), phone: clip(a.phone, 30), reason: clip(a.reason, 300), category: clip(a.category, 40) || 'Other', note: clip(a.note, 500) };
  if (!e.last && !e.guestId) throw err(400, 'Type the last name or the guest ID.');
  if (!e.reason) throw err(400, 'Type the reason.');
  if (!DNR_CATEGORIES.includes(e.category)) throw err(400, 'Pick one of the reasons from the list.');
  if (e.dob && !/^\d{4}-\d{2}-\d{2}$/.test(e.dob)) throw err(400, 'Type the date of birth as year-month-day, or leave it empty.');
  e.hotelId = who.hotelId; e.hotelName = who.hotelName; e.by = who.name; e.byEmail = who.email || ''; e.at = at; e.bdate = bdate || '';
  e.history = [{ at, by: who.name, hotelId: who.hotelId, hotelName: who.hotelName, what: 'Added' }];
  return e;
}
// The first entry that fits this guest: same guest ID (letters and digits only), or the same last AND first name.
// When both the entry and the guest have a date of birth and they differ, a NAME match is dropped (two different people); an ID match stays.
export function dnrMatchIn(list, r) {
  return (list || []).find(e => {
    if (idn(e.guestId) && idn(e.guestId) === idn(r.guestId)) return true;
    if (!(nm(e.last) && nm(e.first) && nm(e.last) === nm(r.last) && nm(e.first) === nm(r.first))) return false;
    return !(e.dob && r.dob && e.dob !== r.dob);
  }) || null;
}
// '' when allowed, else the reason in plain words. actor = { role, master, hotelId }.
// Owner (or the master account): any entry of the group. Manager: only entries their own hotel added. Entries from the old per-hotel list have no hotel: any manager.
export function dnrCanRemove(e, actor) {
  if (actor.master || actor.role === 'owner') return '';
  if (actor.role !== 'manager') return 'Only the owner or a manager can remove an entry.';
  if (!e.hotelId || e.hotelId === actor.hotelId) return '';
  return 'This entry was added by ' + (e.hotelName || 'another hotel') + '. Only its owner, or a manager of ' + (e.hotelName || 'that hotel') + ', can remove it.';
}
export const dnrDay = e => { const d = e.bdate || new Date(e.at).toISOString().slice(0, 10), [y, m, dd] = d.split('-').map(Number); return m + '/' + dd + '/' + y; };

// Before the hotel rules run: make sure the hotel object has a recent copy of the group list (and copy its old entries over, once).
// dir(path, method, body) -> { status, json } talks to the directory object. Never throws: if the directory cannot be reached the old copy stays.
export async function dnrPrepare(core, dir, hotel, req) {
  core.dnrWrapped = true;   // from now on the hotel knows it may have a group list: it will not write to its old list until it has heard from the directory
  try {
    const b = (req && req.body) || {}, a = b.a || {}, force = !!(req && req.path === '/op' && FRESH_OPS.has(b.op) && !(b.op === 'resSave' && a.id)), ttl = core.dnrTtl == null ? DNR_TTL : core.dnrTtl, t = Date.now();
    const age = core.dnrGroup ? t - core.dnrGroup.at : core.dnrNoGroup ? t - core.dnrNoGroup : Infinity;
    if (age < ttl && !force) return;
    if (!core.kv('dnrMigrated', null)) {   // once: copy this hotel's own list into the group list (the directory skips what it already has)
      const old = core.dnrLegacy();
      if (old.length) { const m = await dir('/internal/dnr/import', 'POST', { hotel: hotel.id, entries: old }); if (m.status === 200 && m.json.group) core.setKv('dnrMigrated', { at: t, count: old.length }); }
      else core.setKv('dnrMigrated', { at: t, count: 0 });
    }
    const r = await dir('/internal/dnr/list?hotel=' + encodeURIComponent(hotel.id), 'GET', null);
    if (r.status === 200) core.dnrSet(r.json);
  } catch (e) { /* keep what we have */ }
}
// After the hotel rules ran: an add / remove on the group list is carried out by the directory, then logged.
export async function dnrFinish(core, dir, hotel, me, r) {
  const w = r.dnrWrite; if (!w || r.status !== 200) return r;
  let x; try { x = await dir('/internal/dnr/' + w.op, 'POST', { hotel: hotel.id, entry: w.entry, id: w.id, actor: { role: me.role, master: !!me.master, hotelId: hotel.id, name: me.username || me.name || me.email, email: me.email } }); }
  catch (e) { return { status: 502, json: { error: 'The shared Do Not Rent list could not be reached. Try again.' } }; }
  if (x.status !== 200) return { status: x.status, json: { error: x.json.error || 'The shared Do Not Rent list refused that.' } };
  core.dnrSet(x.json); core.log(me.username || me.name || me.email, w.log);
  return { status: 200, json: { ok: true, ...(x.json.id ? { id: x.json.id } : {}) } };
}
