// Hotel Desk: backup and restore of ONE hotel.
//   buildBackup()  makes a bundle of files: hotel-backup.json (everything, to restore from), a CSV for each kind of record (to open in a spreadsheet), settings.json and README.txt.
//   restorePreview() / restoreRun()  put a backup into an EMPTY hotel (master only). Nothing is replaced, so a hotel that already has data is refused.
//   nightlyJob()  keeps a copy every night for 14 days inside the hotel's own storage.
// A card number is never in a backup: only the card type and last 4 digits exist in the system, and any long number in free text is masked on the way out and on the way in.
// Not in a backup, on purpose: logins and passwords (they belong to the website, not the hotel), manager PINs, channel and e-mail passwords, calendar-link tokens, ID photos.
import { csvOut, zipStore } from './hotel-csv.js';

const now = () => Date.now();
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const money = c => c == null || c === '' ? '' : (Number(c) / 100).toFixed(2);
export const SECRET_KV = ['cardsecrets', 'chsecrets', 'mail', 'pins', 'pinfail', 'icalTokens', 'kiosksess', 'ownmail'];
const SKIP_KV = ['backupDays', 'lastNightly'];   // about the nightly copies themselves, which are not part of a backup
// every table that holds the hotel's own records, in the order they are put back
export const GF_BACKUP_MAX = 25e6;   // characters of guest photos (Staff Chat / folio pictures) in one download; past that the small preview stays and the full picture is left out
export const ID_BACKUP_MAX = 30e6;   // characters of ID photos (AI Check-in) in one backup file; the restore accepts files up to 40 MB
export const TABLES = ['kv', 'res', 'lines', 'blocks', 'audits', 'companies', 'ar', 'grps', 'shifts', 'dnr', 'members', 'work_orders', 'log', 'ari', 'allot', 'media', 'breq', 'setlog', 'hklog', 'auditpack', 'signins', 'lostfound', 'cardtx', 'profiles', 'imports', 'pcfiles', 'guestfiles', 'gthreads', 'gmsgs', 'hkdamage'];   // gthreads / gmsgs = Guest Messages (hotel-guestmsg.js); hkdamage = damage photos from the housekeeping screen (hotel-hk.js)
const JSON_COL = { kv: 'v' };   // tables whose column named here (or "data") holds JSON text
const jcol = t => JSON_COL[t] || 'data';
const HAS_JSON = new Set(['kv', 'res', 'audits', 'companies', 'grps', 'shifts', 'dnr', 'members', 'breq', 'auditpack', 'lostfound', 'profiles', 'imports']);

/* ---------- card numbers: masked wherever they are found ---------- */
const luhn = d => { let s = 0, alt = false; for (let i = d.length - 1; i >= 0; i--) { let n = +d[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } s += n; alt = !alt; } return s % 10 === 0; };
export function maskCards(s) { return String(s).replace(/\b\d(?:[ -]?\d){12,18}\b/g, m => { const d = m.replace(/\D/g, ''); return luhn(d) ? '*'.repeat(d.length - 4) + d.slice(-4) : m; }); }
function scrub(v) { if (typeof v === 'string') return v.length > 12 ? maskCards(v) : v; if (Array.isArray(v)) return v.map(scrub); if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = k === 'dataUrl' || k === 'data' && typeof x === 'string' && x.length > 5000 ? x : scrub(x); return o; } return v; }

/* ---------- reading everything ---------- */
export function readAll(core, o) {
  o = o || {}; const tables = {}, counts = {}; let skippedIds = 0, skippedGf = 0, skippedHk = 0;
  for (const t of TABLES) {
    if (t === 'media' && o.media === false) { tables[t] = []; counts[t] = 0; continue; }
    let rows; try { rows = core.rows('SELECT * FROM ' + t + (t === 'pcfiles' ? (o.ids === false ? " WHERE kind='sig'" : " WHERE kind IN ('sig','aiid') ORDER BY at DESC") : '')); } catch (e) { rows = []; }
    if (t === 'kv') rows = rows.filter(r => !SECRET_KV.includes(r.k) && !SKIP_KV.includes(r.k));
    if (t === 'pcfiles') { let tot = 0; rows = rows.filter(r => { if (r.kind !== 'aiid') return true; tot += String(r.data || '').length; if (tot > ID_BACKUP_MAX) { skippedIds++; return false; } return true; }); }   // newest ID photos first; a very large pile is cut so the file can still be made and restored
    if (t === 'guestfiles') { let tot = 0; rows = rows.slice().sort((a, b) => b.at - a.at).map(r => { if (o.ids === false || (tot += String(r.data || '').length) > GF_BACKUP_MAX) { if (o.ids !== false) skippedGf++; return { ...r, data: '' }; } return r; }); }   // newest first; the nightly copies keep only the small previews
    if (t === 'hkdamage') { let tot = 0; rows = rows.slice().sort((a, b) => b.at - a.at).map(r => { if (o.ids === false || (tot += String(r.data || '').length) > GF_BACKUP_MAX) { if (o.ids !== false && r.data) skippedHk++; return { ...r, data: '' }; } return r; }); }   // damage photos: same as guest photos (the download has the full pictures, the nightly copies keep only the small previews)
    if (t === 'media') { tables[t] = rows; counts[t] = rows.length; continue; }
    tables[t] = rows.map(r => { const x = { ...r }; if (HAS_JSON.has(t)) { try { x[jcol(t)] = JSON.parse(x[jcol(t)]); } catch (e) { /* kept as text */ } } return t === 'pcfiles' || t === 'media' || t === 'guestfiles' || t === 'hkdamage' ? x : scrub(x); }); counts[t] = rows.length;
  }
  const cfg = (tables.kv.find(k => k.k === 'config') || {}).v || {};
  return { format: 'hotel-desk-backup', version: 1, created: new Date(o.at || now()).toISOString(), idPhotosLeftOut: skippedIds, guestPhotosLeftOut: skippedGf, damagePhotosLeftOut: skippedHk, hotel: { name: cfg.name || '', businessDate: cfg.bdate || '' }, counts, tables };
}

/* ---------- the files ---------- */
const rdate = t => t ? new Date(t).toISOString().replace('T', ' ').slice(0, 19) : '';
export function makeFiles(data, o) {
  const T = data.tables, cfg = (T.kv.find(k => k.k === 'config') || {}).v || {}, files = [], add = (name, cols, rows) => files.push({ name, text: csvOut(cols, rows) });
  const res = T.res.map(x => x.data), byId = new Map(res.map(r => [r.id, r])), nm = r => (r.last || '') + (r.first ? ', ' + r.first : '');
  const typeName = c => (cfg.types || []).find(t => t.code === c) ? cfg.types.find(t => t.code === c).name : c, payCodes = new Set((cfg.codes || []).filter(k => ['CASH', 'CRED', 'GFTCRD', 'AREC'].includes(k.type)).map(k => k.code));
  add('rooms.csv', ['Room', 'Type', 'Floor', 'Non-smoking', 'Accessible', 'Rent last', 'Connects to', 'Cleaning schedule', 'Condition'], (cfg.rooms || []).map(r => ({ Room: r.no, Type: r.type, Floor: r.floor, 'Non-smoking': r.nosmoke ? 'yes' : '', Accessible: r.accessible ? 'yes' : '', 'Rent last': r.rentLast ? 'yes' : '', 'Connects to': r.connects || '', 'Cleaning schedule': r.sched || '', Condition: (((T.kv.find(k => k.k === 'roomstate') || {}).v || {})[r.no] || {}).cond || 'R' })));
  { const wk = 'Weekly rate per night (from ' + (cfg.weeklyNights || 7) + ' nights)', mk = 'Short-stay rate per night (from ' + cfg.midNights + ' nights)', mid = cfg.midNights > 0;   // the short-stay column only for a hotel that uses it
    add('room_types.csv', ['Code', 'Name', 'Standard rate', wk].concat(mid ? [mk] : []), (cfg.types || []).map(t => ({ Code: t.code, Name: t.name, 'Standard rate': money(t.rate), [wk]: t.weekly > 0 ? money(t.weekly) : '', ...(mid ? { [mk]: t.mid > 0 ? money(t.mid) : '' } : {}) }))); }
  add('rates_by_date.csv', ['Name', 'From', 'To', 'Room type', 'Days (0=Sun)', 'Rate'], (cfg.rateRules || []).map(r => ({ Name: r.name, From: r.from, To: r.to, 'Room type': r.type, 'Days (0=Sun)': (r.days || []).join(' '), Rate: money(r.rate) })));
  add('rates_and_restrictions.csv', ['Room type', 'Date', 'Plan', 'Rate', 'Min stay', 'Max stay', 'Closed to arrival', 'Closed to departure', 'Stop sell'], T.ari.map(a => ({ 'Room type': a.type, Date: a.date, Plan: a.plan, Rate: money(a.rate), 'Min stay': a.minstay, 'Max stay': a.maxstay, 'Closed to arrival': a.cta ? 'yes' : '', 'Closed to departure': a.ctd ? 'yes' : '', 'Stop sell': a.stop ? 'yes' : '' })));
  add('taxes.csv', ['Code', 'Name', 'Percent'], (cfg.taxes || []).map(t => ({ Code: t.code, Name: t.name, Percent: t.pct })));
  add('posting_codes.csv', ['Code', 'Name', 'Type', 'Taxes'], (cfg.codes || []).map(k => ({ Code: k.code, Name: k.name, Type: k.type, Taxes: (k.tax || []).join(' ') })));
  add('reservations.csv', ['Confirmation #', 'Old confirmation #', 'Status', 'Arrive', 'Depart', 'Nights', 'Room type', 'Room', 'Last name', 'First name', 'Phone', 'E-mail', 'Address', 'City', 'State', 'Zip', 'Country', 'Date of birth', 'Adults', 'Children', 'Rate per night', 'Company', 'Group', 'Source', 'Guarantee', 'Payment type', 'Card type', 'Card last 4', 'Vehicle', 'Requests', 'Notes', 'Pre-checked in', 'Created', 'Checked in', 'Checked out'],
    res.map(r => ({ 'Confirmation #': r.conf, 'Old confirmation #': r.oldConf || '', Status: r.status, Arrive: r.arrive, Depart: r.depart, Nights: Math.round((Date.parse(r.depart) - Date.parse(r.arrive)) / 864e5), 'Room type': r.type, Room: r.room || '', 'Last name': r.last, 'First name': r.first, Phone: r.phone, 'E-mail': r.email, Address: [r.addr1, r.addr2].filter(Boolean).join(' '), City: r.city, State: r.state, Zip: r.zip, Country: r.country, 'Date of birth': r.dob || '', Adults: r.adults, Children: r.children || 0, 'Rate per night': money(r.rate), Company: r.company || '', Group: r.groupName || '', Source: r.source || '', Guarantee: r.guarantee || '', 'Payment type': r.payType || '', 'Card type': r.cardType || '', 'Card last 4': r.cardLast4 || '', Vehicle: r.vehicle || '', Requests: r.requests || '', Notes: r.notes || '', 'Pre-checked in': r.pc ? 'yes' : '', Created: rdate(r.created), 'Checked in': rdate(r.ciAt), 'Checked out': rdate(r.coAt) })));
  const gk = new Map();   // one line for each guest (same e-mail, or same name and phone)
  const addG = (g, src) => { const em = String(g.email || '').toLowerCase(), key = em || ((g.last || '') + '|' + (g.first || '') + '|' + String(g.phone || '').replace(/\D/g, '')).toLowerCase(); if (!key.replace(/\|/g, '')) return; const x = gk.get(key) || { Last: g.last || '', First: g.first || '', Phone: g.phone || '', 'E-mail': g.email || '', Address: [g.addr1, g.city, g.state, g.zip].filter(Boolean).join(', '), Stays: 0, 'Member #': '', 'Old guest #': g.oldId || '' }; if (src === 'res' && ['out', 'inhouse'].includes(g.status)) x.Stays++; if (src === 'member') x['Member #'] = g.number; gk.set(key, x); };
  for (const r of res) if (!r.erased) addG(r, 'res'); for (const m of T.members) addG(m.data, 'member'); for (const p of T.profiles) addG(p.data, 'profile');
  add('guests.csv', ['Last', 'First', 'Phone', 'E-mail', 'Address', 'Stays', 'Member #', 'Old guest #'], [...gk.values()].sort((a, b) => a.Last.localeCompare(b.Last)));
  const lineRow = l => { const r = byId.get(l.res) || {}; return { 'Confirmation #': r.conf || '', Guest: nm(r), Date: l.bdate, Code: l.code, Description: l.descr, Comment: l.comment || '', Amount: money(l.amount), User: l.user, Voided: l.voided ? 'yes' : '' }; };
  add('folio_lines.csv', ['Confirmation #', 'Guest', 'Date', 'Code', 'Description', 'Comment', 'Amount', 'User', 'Voided'], T.lines.map(lineRow));
  add('payments.csv', ['Confirmation #', 'Guest', 'Date', 'Code', 'Description', 'Amount', 'Card type', 'Card last 4', 'User'], T.lines.filter(l => payCodes.has(l.code)).map(l => { const r = byId.get(l.res) || {}; return { 'Confirmation #': r.conf || '', Guest: nm(r), Date: l.bdate, Code: l.code, Description: l.descr, Amount: money(l.amount), 'Card type': r.cardType || '', 'Card last 4': r.cardLast4 || '', User: l.user }; }));
  add('companies.csv', ['Id', 'Name', 'Type', 'Contact', 'Phone', 'E-mail', 'Address', 'Corporate id', 'Direct bill', 'Credit limit', 'Negotiated rate', 'Old company #', 'Notes'], T.companies.map(x => ({ Id: x.id, Name: x.data.name, Type: x.data.type || 'company', Contact: x.data.contact, Phone: x.data.phone, 'E-mail': x.data.email, Address: x.data.address, 'Corporate id': x.data.corpId, 'Direct bill': x.data.directBill ? 'yes' : '', 'Credit limit': money(x.data.limit), 'Negotiated rate': money(x.data.rate), 'Old company #': x.data.oldId || '', Notes: x.data.notes })));
  add('company_ledger.csv', ['Company', 'Date', 'Kind', 'Description', 'Amount', 'User'], T.ar.map(a => ({ Company: ((T.companies.find(c => c.id === a.company) || {}).data || {}).name || a.company, Date: a.bdate, Kind: a.kind, Description: a.descr, Amount: money(a.amount), User: a.user })));
  add('groups.csv', ['Id', 'Name', 'Status', 'Arrive', 'Depart', 'Contact', 'Phone', 'E-mail', 'Cut-off', 'Rooms blocked', 'Notes'], T.grps.map(g => ({ Id: g.id, Name: g.data.name, Status: g.data.status, Arrive: g.data.arrive, Depart: g.data.depart, Contact: g.data.contact, Phone: g.data.phone, 'E-mail': g.data.email, 'Cut-off': g.data.cutoff || '', 'Rooms blocked': Object.entries(g.data.blocks || {}).map(([k, v]) => k + ' ' + v).join('; '), Notes: g.data.notes })));
  add('members.csv', ['Member #', 'Last', 'First', 'Phone', 'E-mail', 'Points', 'Lifetime points', 'Stays', 'Joined'], T.members.map(m => ({ 'Member #': m.data.number, Last: m.data.last, First: m.data.first, Phone: m.data.phone, 'E-mail': m.data.email, Points: m.data.points, 'Lifetime points': m.data.earned, Stays: m.data.stays, Joined: m.data.joined })));
  add('guest_profiles.csv', ['Last', 'First', 'Phone', 'E-mail', 'Address', 'City', 'State', 'Zip', 'Country', 'Old guest #', 'Notes', 'Imported'], T.profiles.map(p => ({ Last: p.data.last, First: p.data.first, Phone: p.data.phone, 'E-mail': p.data.email, Address: p.data.addr1, City: p.data.city, State: p.data.state, Zip: p.data.zip, Country: p.data.country, 'Old guest #': p.data.oldId || '', Notes: p.data.notes || '', Imported: rdate(p.data.at) })));
  const hist = []; for (const r of res) for (const h of r.history || []) hist.push({ When: rdate(h.at), 'Confirmation #': r.conf, Guest: nm(r), Who: h.by, What: h.what });
  add('history_reservations.csv', ['When', 'Confirmation #', 'Guest', 'Who', 'What'], hist);
  add('history_activity_log.csv', ['When', 'User', 'What'], T.log.map(l => ({ When: rdate(l.at), User: l.user, What: l.line })));
  add('history_settings_changes.csv', ['When', 'User', 'Role', 'Area', 'Setting', 'Old', 'New'], T.setlog.map(l => ({ When: rdate(l.at), User: l.user, Role: l.role, Area: l.area, Setting: l.key, Old: l.old, New: l.new })));
  add('night_audits.csv', ['Business date', 'Summary'], T.audits.map(a => ({ 'Business date': a.bdate, Summary: JSON.stringify(a.data).slice(0, 4000) })));
  files.push({ name: 'settings.json', text: JSON.stringify({ config: cfg, note: 'The hotel\'s setup: property, rooms, types, taxes, codes, policies and every rule.' }, null, 2) });
  files.unshift({ name: 'hotel-backup.json', text: JSON.stringify(data) });
  files.unshift({ name: 'README.txt', text: readme(data, files) });
  return files;
}
function readme(data, files) {
  const n = data.counts, L = [];
  L.push('HOTEL DESK BACKUP', '=================', '', 'Hotel: ' + (data.hotel.name || '(no name)'), 'Made on: ' + data.created, 'Business date at that moment: ' + (data.hotel.businessDate || ''), '',
    'WHAT IS IN THIS FOLDER', '----------------------',
    'hotel-backup.json            Everything, in one file. This is the file to use for "Restore from backup" (Setup > Backup and Restore). Do not edit it.',
    'settings.json                The hotel setup and every rule, easy to read.',
    'rooms.csv, room_types.csv    Rooms (with their condition) and room types with their standard rate.',
    'rates_by_date.csv            Special rates for date ranges. rates_and_restrictions.csv is the online rates and restrictions grid.',
    'taxes.csv, posting_codes.csv Taxes and the codes used on folios (charges and payments).',
    'reservations.csv             Every reservation: dates, guest, room, rate, status, card TYPE and LAST 4 DIGITS only.',
    'guests.csv                   One line for each guest, built from reservations, members and imported profiles. guest_profiles.csv are imported profiles.',
    'folio_lines.csv, payments.csv Every charge, payment and adjustment. Amounts are in dollars; payments are negative.',
    'companies.csv, company_ledger.csv, groups.csv, members.csv   Companies and direct-bill accounts, their ledger, groups, rewards members.',
    'history_*.csv               Who did what: each reservation\'s changes, the hotel activity log and every settings change.',
    'night_audits.csv            The closed days.', '',
    'COUNTS', '------', ...Object.entries(n).filter(([, v]) => v).map(([k, v]) => '  ' + k.padEnd(14) + v), '',
    'WHAT IS NOT IN IT (on purpose)', '------------------------------',
    '- Card numbers. The system never stores them: only the card type and the last 4 digits. Any long number typed into a note is hidden.',
    '- Logins and passwords. They belong to the website and are not hotel data. A restored hotel keeps its current logins.',
    '- Manager PINs, e-mail and channel passwords, and calendar-link secrets. Set them again after a restore.',
    '- Photos of guests\' IDs. They are private and follow the hotel\'s privacy rules. Signatures drawn for pre-check-in are kept.', '',
    'HOW TO PUT IT BACK', '-----------------', 'Only the website seller (master account) can restore, and only into a hotel that is still empty: no reservations, folios, companies or groups.',
    'Open the empty hotel > Setup > Backup and Restore > choose hotel-backup.json (or this .zip) > check the counts it shows > Restore.', '',
    'Keep this folder somewhere private. It holds guest names, phone numbers and e-mail addresses.');
  return L.join('\r\n') + '\r\n';
}
export function buildBackup(core, o) {
  o = o || {}; const data = readAll(core, o), files = makeFiles(data, o), zip = zipStore(files, o.at);
  const name = (String((data.hotel.name || 'hotel')).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'hotel') + '-backup-' + data.created.slice(0, 10) + '.zip';
  return { name, zip: Buffer.from(zip).toString('base64'), bytes: zip.length, files: files.map(f => ({ name: f.name, bytes: f.text.length })), counts: summary(data), tables: data.counts };
}
// plain-English counts for the screens
export function summary(data) {
  const T = data.tables, cfg = (T.kv.find(k => k.k === 'config') || {}).v || {};
  return { rooms: (cfg.rooms || []).length, roomTypes: (cfg.types || []).length, rateLines: (cfg.rateRules || []).length + T.ari.length, reservations: T.res.length, folioLines: T.lines.length, payments: T.lines.filter(l => (cfg.codes || []).some(k => k.code === l.code && ['CASH', 'CRED', 'GFTCRD', 'AREC'].includes(k.type))).length, companies: T.companies.length, groups: T.grps.length, members: T.members.length, guestProfiles: T.profiles.length, history: T.log.length + T.setlog.length };
}

/* ---------- restore (master only, empty hotel only) ---------- */
export function isEmpty(core) { for (const t of ['res', 'lines', 'companies', 'ar', 'grps', 'members', 'profiles', 'shifts', 'blocks', 'audits', 'work_orders', 'breq', 'lostfound', 'dnr']) if (core.one('SELECT 1 x FROM ' + t + ' LIMIT 1')) return false; return true; }
const colsOf = (core, t) => core.rows('PRAGMA table_info(' + t + ')').map(x => x.name);
// Reads and checks the backup text. Returns { data, counts, summary, warnings }. Throws plain 400s for anything wrong.
export function restoreCheck(core, text) {
  let data; try { data = JSON.parse(String(text || '')); } catch (e) { throw err(400, 'That file is not a Hotel Desk backup (it could not be read). Choose hotel-backup.json from the backup folder.'); }
  if (!data || data.format !== 'hotel-desk-backup') throw err(400, 'That file is not a Hotel Desk backup. Choose hotel-backup.json from the backup folder.');
  if (data.version !== 1) throw err(400, 'This backup was made by a newer version (' + data.version + '). Update Hotel Desk first.');
  const T = data.tables; if (!T || typeof T !== 'object') throw err(400, 'The backup has no tables.'); const warnings = [], counts = {};
  for (const t of Object.keys(T)) if (!TABLES.includes(t)) throw err(400, 'The backup holds a table this version does not know (' + t + ').');
  for (const t of TABLES) { T[t] = T[t] || []; if (!Array.isArray(T[t])) throw err(400, 'The backup table ' + t + ' is damaged.'); }
  for (const t of TABLES) {
    const cols = colsOf(core, t); counts[t] = T[t].length;
    for (const [i, row] of T[t].entries()) { if (!row || typeof row !== 'object' || Array.isArray(row)) throw err(400, 'Row ' + (i + 1) + ' of ' + t + ' is damaged.');
      for (const [k, v] of Object.entries(row)) { if (!cols.includes(k)) throw err(400, 'Row ' + (i + 1) + ' of ' + t + ' has an unknown column (' + k + ').'); if (v !== null && !['string', 'number', 'boolean'].includes(typeof v) && !(k === jcol(t) && HAS_JSON.has(t))) throw err(400, 'Row ' + (i + 1) + ' of ' + t + ' has a value that cannot be restored (' + k + ').'); } }
  }
  const kv = T.kv.find(k => k.k === 'config'); if (!kv || !kv.v || !Array.isArray(kv.v.rooms) || !Array.isArray(kv.v.types) || !kv.v.types.length) throw err(400, 'The backup has no hotel setup (rooms and room types).');
  for (const k of T.kv) if (SECRET_KV.includes(k.k)) throw err(400, 'The backup holds a secret setting (' + k.k + '), which a real backup never does. It was not made by Hotel Desk.');
  const resIds = new Set(); for (const r of T.res) { if (!r.data || typeof r.data !== 'object' || r.data.id !== r.id) throw err(400, 'Reservation ' + r.id + ' does not match its record.'); if (resIds.has(r.id)) throw err(400, 'Reservation ' + r.id + ' is in the backup twice.'); resIds.add(r.id); if (!(kv.v.types || []).some(t => t.code === r.data.type)) warnings.push('Reservation ' + r.data.conf + ' uses room type ' + r.data.type + ', which is not in the setup.'); }
  for (const l of T.lines) if (!resIds.has(l.res)) throw err(400, 'A folio line belongs to reservation ' + l.res + ', which is not in the backup.');
  const coIds = new Set(T.companies.map(c => c.id)); for (const a of T.ar) if (!coIds.has(a.company)) throw err(400, 'A company ledger line belongs to company ' + a.company + ', which is not in the backup.');
  for (const f of T.pcfiles) if (!resIds.has(f.res)) throw err(400, 'A signature or ID photo belongs to reservation ' + f.res + ', which is not in the backup.');
  for (const f of T.guestfiles) if (!resIds.has(f.res)) throw err(400, 'A guest photo belongs to reservation ' + f.res + ', which is not in the backup.');
  return { data, counts, summary: summary(data), warnings: warnings.slice(0, 20), name: (data.hotel || {}).name || '', created: data.created || '' };
}
const ins = (core, t, row) => { const ks = Object.keys(row); if (!ks.length) return; const vals = ks.map(k => { const v = row[k]; return k === jcol(t) && HAS_JSON.has(t) && typeof v === 'object' && v !== null ? JSON.stringify(scrub(v)) : typeof v === 'boolean' ? (v ? 1 : 0) : v; }); core.sql.exec('INSERT INTO ' + t + '(' + ks.join(',') + ') VALUES(' + ks.map(() => '?').join(',') + ')', ...vals); };
export function restoreRun(core, text, me) {
  if (!isEmpty(core)) throw err(409, 'This hotel already has reservations, companies or other records. A backup can only be restored into an empty hotel, so nothing was changed.');
  const chk = restoreCheck(core, text), T = chk.data.tables;
  try { for (const t of TABLES) { if (t === 'kv') { core.sql.exec("DELETE FROM kv WHERE k NOT IN ('" + SECRET_KV.join("','") + "')"); } for (const row of T[t]) ins(core, t, row); } }
  catch (e) { for (const t of TABLES) { try { core.sql.exec(t === 'kv' ? "DELETE FROM kv WHERE k NOT IN ('" + SECRET_KV.join("','") + "')" : 'DELETE FROM ' + t); } catch (x) { /* best effort */ } } throw err(500, 'The restore stopped and was undone, so the hotel is empty again. ' + String(e && e.message || e).slice(0, 150)); }
  { const k = core.kv('channex', null); if (k) { k.on = false; k.msgOn = false; core.setKv('channex', k); } }   // a restored hotel never starts sending to Channex by itself: the master switches it on again
  core.log(me.username, 'restored a backup made ' + chk.created + ': ' + chk.summary.reservations + ' reservations'); return { counts: chk.counts, summary: chk.summary };
}

/* ---------- the nightly copy (kept 14 days) ---------- */
const KEEP = 14, PART = 400000;
const dayOf = (tz, ms) => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'America/New_York' }).format(new Date(ms)); } catch (e) { return new Date(ms).toISOString().slice(0, 10); } };
const hourOf = (tz, ms) => { try { return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'America/New_York', hour: '2-digit', hour12: false }).format(new Date(ms))) % 24; } catch (e) { return 12; } };
export function nightlyJob(core, c, ms) {
  if (((c.rules || {}).privacy || {}).nightlyBackup === false) return 0;
  const day = dayOf(core.hotelTz, ms); if (hourOf(core.hotelTz, ms) < 3 || core.kv('lastNightly', '') === day) return 0; core.setKv('lastNightly', day);
  return nightlySave(core, day, ms);
}
export function nightlySave(core, day, ms) {
  const text = JSON.stringify(readAll(core, { media: false, ids: false, at: ms }));   // the nightly copy leaves the ID photos out (14 copies of them would fill the hotel's storage); the owner's download has them core.sql.exec('DELETE FROM backups WHERE day=?', day);
  for (let i = 0, p = 0; i < text.length; i += PART, p++) core.sql.exec('INSERT INTO backups(day,part,data) VALUES(?,?,?)', day, p, text.slice(i, i + PART));
  const list = core.kv('backupDays', []).filter(x => x.day !== day); list.push({ day, at: ms || now(), chars: text.length }); list.sort((a, b) => a.day < b.day ? -1 : 1);
  while (list.length > KEEP) { const o = list.shift(); core.sql.exec('DELETE FROM backups WHERE day=?', o.day); }
  core.setKv('backupDays', list); return 1;
}
export const nightlyList = core => core.kv('backupDays', []).slice().reverse();
export function nightlyText(core, day) { const parts = core.rows('SELECT data FROM backups WHERE day=? ORDER BY part', String(day)); return parts.length ? parts.map(x => x.data).join('') : null; }
export function nightlyZip(core, day) {
  const text = nightlyText(core, day); if (text == null) throw err(404, 'There is no nightly copy for that day.'); const data = JSON.parse(text), files = makeFiles(data), zip = zipStore(files);
  return { name: 'nightly-copy-' + day + '.zip', zip: Buffer.from(zip).toString('base64'), bytes: zip.length, files: files.map(f => ({ name: f.name, bytes: f.text.length })), counts: summary(data) };
}
