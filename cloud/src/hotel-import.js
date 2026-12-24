// Hotel Desk: import from another system (Setup > Import Data). The desk uploads a CSV export of guests, FUTURE reservations or companies,
// matches the file's columns to ours (presets fill most of it), looks at a preview with every problem, imports, and can undo the import.
// Reservations keep the other system's confirmation number as "Old confirmation #" (res.oldConf). No sample data from any real system is in this code:
// the preset column names are plausible guesses, and the person can always change the match.
import { csvParse } from './hotel-csv.js';
import { addDays, nightsBetween } from './hotel-ari.js';

const now = () => Date.now();
const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const norm = h => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const digits = s => String(s || '').replace(/\D/g, '');
const LIMIT = { guests: 5000, reservations: 1000, companies: 2000 };

/* ---------- what can be matched ---------- */
// k = our field, label, need = must be filled, any = words that usually mean it (used by every preset)
const F = (k, label, any, need) => ({ k, label, any, need: !!need });
export const FIELDS = {
  guests: [F('oldId', 'Old guest #', ['guestid', 'guestnumber', 'profileid', 'profileno', 'customerid', 'clientid']), F('name', 'Full name', ['guestname', 'name', 'fullname', 'customername']), F('first', 'First name', ['firstname', 'first', 'givenname', 'fname']), F('last', 'Last name', ['lastname', 'last', 'surname', 'familyname', 'lname'], true),
    F('email', 'E-mail', ['email', 'emailaddress', 'emailid', 'mail']), F('phone', 'Phone', ['phone', 'phonenumber', 'mobile', 'mobilephone', 'cell', 'telephone', 'contactnumber']), F('addr1', 'Address', ['address', 'address1', 'street', 'streetaddress', 'addressline1']), F('city', 'City', ['city', 'town']), F('state', 'State', ['state', 'stateprovince', 'province', 'region']), F('zip', 'Postal code', ['zip', 'zipcode', 'postalcode', 'postcode', 'pincode']), F('country', 'Country', ['country', 'nationality']), F('notes', 'Notes', ['notes', 'note', 'comments', 'remarks'])],
  reservations: [F('oldConf', 'Old confirmation #', ['confirmationnumber', 'confirmation', 'confno', 'conf', 'reservationnumber', 'reservationno', 'reservationid', 'bookingid', 'bookingnumber', 'resno', 'reference'], true), F('name', 'Full name', ['guestname', 'name', 'fullname', 'guest']), F('first', 'First name', ['firstname', 'first', 'givenname']), F('last', 'Last name', ['lastname', 'last', 'surname']),
    F('email', 'E-mail', ['email', 'emailaddress', 'guestemail']), F('phone', 'Phone', ['phone', 'phonenumber', 'mobile', 'telephone', 'guestphone']), F('arrive', 'Arrival date', ['arrival', 'arrivaldate', 'checkin', 'checkindate', 'startdate', 'from'], true), F('depart', 'Departure date', ['departure', 'departuredate', 'checkout', 'checkoutdate', 'enddate', 'to']), F('nights', 'Nights', ['nights', 'numberofnights', 'nonights', 'noofnights', 'los']),
    F('roomType', 'Room type', ['roomtype', 'room', 'roomcategory', 'category', 'unittype', 'accommodation']), F('adults', 'Adults', ['adults', 'adult', 'noofadults', 'adultcount']), F('children', 'Children', ['children', 'child', 'kids', 'noofchildren', 'childcount']),
    F('rate', 'Rate per night', ['rate', 'nightlyrate', 'averagerate', 'adr', 'roomrate', 'dailyrate']), F('total', 'Total for the stay', ['total', 'grandtotal', 'totalamount', 'staytotal', 'amount']), F('company', 'Company', ['company', 'companyname', 'account', 'corporate']), F('source', 'Where it came from', ['source', 'channel', 'origin', 'marketsegment']), F('status', 'Status', ['status', 'reservationstatus']), F('notes', 'Notes', ['notes', 'note', 'comments', 'remarks', 'specialrequests'])],
  companies: [F('oldId', 'Old company #', ['companyid', 'accountnumber', 'accountno', 'profileid', 'id', 'code']), F('name', 'Company name', ['companyname', 'name', 'account', 'accountname', 'organization'], true), F('contact', 'Contact person', ['contact', 'contactperson', 'contactname', 'attn']), F('phone', 'Phone', ['phone', 'phonenumber', 'telephone', 'mobile']), F('email', 'E-mail', ['email', 'emailaddress']),
    F('address', 'Address', ['address', 'street', 'billingaddress', 'streetaddress']), F('corpId', 'Corporate id', ['corporateid', 'corpid', 'taxid', 'accountcode']), F('notes', 'Notes', ['notes', 'note', 'comments', 'remarks'])],
};
// Presets only put a system's usual column names first. Everything is plausible, never a promise: the person checks and changes the match on the next screen.
export const PRESETS = [
  { id: 'generic', name: 'Generic CSV', hint: 'Any spreadsheet with a header row. Columns are matched by their names.', by: {} },
  { id: 'cloudbeds', name: 'Cloudbeds-style export', hint: 'Columns like "Reservation Number", "Check-In Date", "Room Type", "Grand Total".', by: { reservations: { oldConf: ['reservationnumber'], arrive: ['checkindate'], depart: ['checkoutdate'], total: ['grandtotal'], roomType: ['roomtype'], phone: ['phonenumber'] }, guests: { addr1: ['address1'], state: ['stateprovince'], zip: ['postalcode'] }, companies: { name: ['companyname'] } } },
  { id: 'ezee', name: 'eZee-style export', hint: 'Columns like "Reservation No", "Arrival", "Departure", "No. of Nights", "Adult", "Child".', by: { reservations: { oldConf: ['reservationno'], arrive: ['arrival'], depart: ['departure'], nights: ['noofnights'], adults: ['adult'], children: ['child'], phone: ['mobile'] }, guests: { phone: ['mobile'], addr1: ['address'] }, companies: { name: ['companyname'], contact: ['contactperson'] } } },
  { id: 'choice', name: 'choiceADVANTAGE-style arrivals list', hint: 'An arrivals list with "Conf #", "Last Name", "First Name", "Arrival Date", "Departure Date", "Room Type", "# Adults".', by: { reservations: { oldConf: ['conf', 'confno'], last: ['lastname'], first: ['firstname'], arrive: ['arrivaldate'], depart: ['departuredate'], adults: ['adults', 'noofadults'], children: ['children'], roomType: ['roomtype'] }, guests: { oldId: ['profileno'] }, companies: { name: ['companyprofilename', 'companyname'], oldId: ['profileno'] } } },
];
// -> { fieldKey: column index or -1 }
export function autoMap(kind, headers, presetId) {
  const hs = headers.map(norm), pre = (PRESETS.find(p => p.id === presetId) || PRESETS[0]).by[kind] || {}, used = new Set(), out = {};
  for (const f of FIELDS[kind]) { const first = (pre[f.k] || []).concat(f.any); let at = -1; for (const w of first) { const i = hs.findIndex((h, j) => h === w && !used.has(j)); if (i >= 0) { at = i; break; } } if (at >= 0) used.add(at); out[f.k] = at; }
  return out;
}

/* ---------- reading values ---------- */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y, m, d) => { y = +y; if (y < 100) y += 2000; const s = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'), t = new Date(s + 'T00:00:00Z'); return m >= 1 && m <= 12 && d >= 1 && !isNaN(t) && t.toISOString().slice(0, 10) === s ? s : ''; };
export function parseDate(v, order) {
  const s = String(v || '').trim(); if (!s) return ''; let m;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(s))) return iso(m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:[T ,].*)?$/.exec(s))) { let a = +m[1], b = +m[2]; if (a > 12 && b <= 12) return iso(m[3], b, a); if (b > 12 && a <= 12) return iso(m[3], a, b); return order === 'dmy' ? iso(m[3], b, a) : iso(m[3], a, b); }
  if ((m = /^(\d{1,2})[ -]([A-Za-z]{3,9})\.?,?[ -](\d{2}|\d{4})$/.exec(s))) { const i = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); return i >= 0 ? iso(m[3], i + 1, +m[1]) : ''; }
  if ((m = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(s))) { const i = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); return i >= 0 ? iso(m[3], i + 1, +m[2]) : ''; }
  return '';
}
const cents = v => { const s = String(v == null ? '' : v).replace(/[^0-9.,-]/g, '').replace(/,(?=\d{3}(\D|$))/g, ''); if (!s) return null; const n = Number(s.replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
const cleanPhone = s => clip(s, 30);
const validEmail = s => !s || /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/i.test(s);
const tidyName = s => { s = clip(s, 60); return s && (s === s.toUpperCase() || s === s.toLowerCase()) ? s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : s; };
function splitName(full, order) {
  const s = clip(full, 120); if (!s) return { first: '', last: '' };
  if (s.includes(',')) { const [l, ...f] = s.split(','); return { last: tidyName(l), first: tidyName(f.join(' ')) }; }
  const w = s.split(/\s+/); if (w.length === 1) return { first: '', last: tidyName(w[0]) };
  return order === 'lastfirst' ? { last: tidyName(w[0]), first: tidyName(w.slice(1).join(' ')) } : { first: tidyName(w.slice(0, -1).join(' ')), last: tidyName(w[w.length - 1]) };
}
const cell = (row, i) => (i >= 0 && i < row.length ? String(row[i] == null ? '' : row[i]).trim() : '');
const guess = (c, v) => { const n = norm(v); if (!n) return ''; const t = c.types.find(t => norm(t.code) === n || norm(t.name) === n) || c.types.find(t => n.includes(norm(t.name)) || (norm(t.name).length > 3 && norm(t.name).includes(n))); return t ? t.code : ''; };

/* ---------- checking the rows (nothing is saved) ---------- */
// o: { kind, text, map {field: column index}, preset, typeMap {their value: our code}, order 'mdy'|'dmy', nameOrder 'firstlast'|'lastfirst', skipDup (default true), overbook, defaultType, source, file }
export function check(core, c, o) {
  const kind = o.kind; if (!FIELDS[kind]) throw err(400, 'Pick what you are importing: guests, future reservations or companies.');
  const t = csvParse(o.text); if (!t.headers.length || !t.rows.length) throw err(400, 'That file has no rows. Save the export as CSV with a header row and try again.');
  if (t.rows.length > LIMIT[kind]) throw err(400, 'That file has ' + t.rows.length + ' rows. Import at most ' + LIMIT[kind] + ' ' + (kind === 'reservations' ? 'reservations' : kind) + ' at a time: split the file and import it in parts.');
  const map = {}, am = autoMap(kind, t.headers, o.preset); for (const f of FIELDS[kind]) { const v = o.map && f.k in o.map ? o.map[f.k] : am[f.k]; const i = v === '' || v == null ? -1 : Number(v); map[f.k] = Number.isInteger(i) && i >= 0 && i < t.headers.length ? i : -1; }
  const order = o.order === 'dmy' ? 'dmy' : 'mdy', skipDup = o.skipDup !== false, typeMap = o.typeMap || {}, problems = [], rows = [], unknown = new Map();
  const nameMapped = map.name >= 0, hasLast = map.last >= 0; if (kind !== 'companies' && !hasLast && !nameMapped) throw err(400, 'Match the guest\'s name: either a Last name column or a Full name column.');
  for (const f of FIELDS[kind]) if (f.need && map[f.k] < 0 && !(f.k === 'last' && nameMapped)) throw err(400, 'Match the "' + f.label + '" column first. It is needed for every ' + (kind === 'guests' ? 'guest' : kind === 'companies' ? 'company' : 'reservation') + '.');
  if (kind === 'reservations' && map.depart < 0 && map.nights < 0) throw err(400, 'Match either a Departure date column or a Nights column.');
  const seen = new Set(), exist = existing(core, kind), avail = new Map(); const bd = c.bdate;
  t.rows.forEach((raw, i) => {
    const line = i + 2, g = k => cell(raw, map[k]); let msgs = [], level = 'ok', d = {};
    const bad = m => { msgs.push(m); level = 'error'; }, skip = m => { msgs.push(m); if (level !== 'error') level = 'skip'; }, warn = m => { msgs.push(m); if (level === 'ok') level = 'warn'; };
    if (kind === 'companies') {
      d = { name: clip(g('name'), 80), contact: clip(g('contact'), 80), phone: cleanPhone(g('phone')), email: clip(g('email'), 100).toLowerCase(), address: clip(g('address'), 200), corpId: clip(g('corpId'), 30), notes: clip(g('notes'), 500), oldId: clip(g('oldId'), 40) };
      if (!d.name) bad('There is no company name.'); if (!validEmail(d.email)) { warn('The e-mail address "' + d.email + '" looks wrong. It was left out.'); d.email = ''; }
      const key = d.name.toLowerCase(); if (d.name && (exist.names.has(key) || seen.has(key))) { if (skipDup) skip('A company called "' + d.name + '" ' + (seen.has(key) ? 'is in this file twice.' : 'already exists.')); else warn('A company with this name already exists. It will be added again.'); } seen.add(key);
    } else {
      const nm = (hasLast ? { last: tidyName(g('last')), first: tidyName(g('first')) } : splitName(g('name'), o.nameOrder)); if (hasLast && !g('first') && nameMapped) { const s = splitName(g('name'), o.nameOrder); nm.first = s.first; }
      d = { last: nm.last, first: nm.first, email: clip(g('email'), 100).toLowerCase(), phone: cleanPhone(g('phone')), notes: clip(g('notes'), kind === 'guests' ? 500 : 1000) };
      if (!d.last) bad('There is no last name.'); if (!validEmail(d.email)) { warn('The e-mail address "' + d.email + '" looks wrong. It was left out.'); d.email = ''; }
      if (kind === 'guests') {
        Object.assign(d, { oldId: clip(g('oldId'), 40), addr1: clip(g('addr1'), 100), city: clip(g('city'), 60), state: clip(g('state'), 30), zip: clip(g('zip'), 15), country: clip(g('country'), 40) });
        const k1 = d.email ? 'e:' + d.email : '', k2 = d.last ? 'n:' + (d.last + '|' + d.first + '|' + digits(d.phone).slice(-10)).toLowerCase() : '';
        const dup = (k1 && (exist.keys.has(k1) || seen.has(k1))) || (k2 && (exist.keys.has(k2) || seen.has(k2)));
        if (dup) { if (skipDup) skip('This guest is already ' + ((k1 && seen.has(k1)) || (k2 && seen.has(k2)) ? 'in this file.' : 'in the hotel.')); else warn('This guest already exists. It will be added again.'); } if (k1) seen.add(k1); if (k2) seen.add(k2);
      } else {
        d.oldConf = clip(g('oldConf'), 40); if (!d.oldConf) bad('There is no confirmation number.');
        d.arrive = parseDate(g('arrive'), order); if (!d.arrive) bad('The arrival date "' + g('arrive') + '" cannot be read.');
        const nts = g('nights') ? Math.round(Number(g('nights'))) : 0;
        if (map.depart >= 0 && g('depart')) { d.depart = parseDate(g('depart'), order); if (!d.depart) bad('The departure date "' + g('depart') + '" cannot be read.'); } else if (nts >= 1 && nts <= 365 && d.arrive) d.depart = addDays(d.arrive, nts); else if (d.arrive) bad('There is no departure date and no number of nights.');
        if (d.arrive && d.depart && d.depart <= d.arrive) bad('The departure (' + d.depart + ') is not after the arrival (' + d.arrive + ').'); else if (d.arrive && d.depart && nightsBetween(d.arrive, d.depart) > 365) bad('The stay is longer than 365 nights.');
        if (d.arrive && d.arrive < bd && level !== 'error') skip('The arrival (' + d.arrive + ') is before today (' + bd + '). Only future reservations are imported.');
        const st = g('status').toLowerCase(); if (st && /cancel|no.?show|checked.?out|void|deleted|declin/.test(st) && level !== 'error') skip('Its status is "' + g('status') + '".'); else if (st && /checked.?in|in.?house/.test(st) && level !== 'error') skip('Its status is "' + g('status') + '" (the guest is already in the hotel).');
        const tv = g('roomType'); if (tv) { const our = typeMap[tv] && c.types.some(x => x.code === typeMap[tv]) ? typeMap[tv] : guess(c, tv); if (our) d.type = our; else { unknown.set(tv, (unknown.get(tv) || 0) + 1); bad('Room type "' + tv + '" is not matched to one of ours yet.'); } } else if (o.defaultType && c.types.some(x => x.code === o.defaultType)) d.type = o.defaultType; else bad('There is no room type.');
        d.adults = g('adults') ? Math.round(Number(g('adults'))) : 1; d.children = g('children') ? Math.round(Number(g('children'))) : 0; if (!(d.adults >= 1 && d.adults <= 20)) { warn('Adults "' + g('adults') + '" was changed to 1.'); d.adults = 1; } if (!(d.children >= 0 && d.children <= 10)) { warn('Children "' + g('children') + '" was changed to 0.'); d.children = 0; }
        const rate = cents(g('rate')), total = cents(g('total')); if (g('rate') && (Number.isNaN(rate) || rate < 0)) warn('The rate "' + g('rate') + '" cannot be read. Our standard rate is used.'); else if (rate != null && rate >= 0) d.rate = rate;
        if (d.rate == null && total != null && !Number.isNaN(total) && total > 0 && d.arrive && d.depart && d.depart > d.arrive) { d.rate = Math.round(total / nightsBetween(d.arrive, d.depart)); warn('The rate per night was worked out from the total (' + (total / 100).toFixed(2) + ' divided by the nights). Check whether the total included tax.'); }
        d.company = clip(g('company'), 80); d.source = clip(g('source'), 30) || o.source || 'Import'; d.name = d.last;
        const dk = 'c:' + d.oldConf.toLowerCase(); if (d.oldConf && (exist.confs.has(d.oldConf.toLowerCase()) || seen.has(dk))) { if (skipDup) skip('Confirmation ' + d.oldConf + ' was ' + (seen.has(dk) ? 'already in this file.' : 'already imported.')); else warn('Confirmation ' + d.oldConf + ' already exists. It will be added again.'); } seen.add(dk);
        if (level === 'ok' || level === 'warn') {   // is there a room left? Counts what earlier rows of this file already use.
          const used = (() => { let m = 0; for (let x = d.arrive; x < d.depart; x = addDays(x, 1)) m = Math.max(m, avail.get(d.type + x) || 0); return m; })();
          const left = core.availOfType(c, d.type, d.arrive, d.depart); if (left - used < 1) { if (o.overbook) warn('No ' + d.type + ' room is left for these dates. It will be imported anyway (overbooked).'); else bad('No ' + d.type + ' room is left for ' + d.arrive + ' to ' + d.depart + '. Tick "import even when full" to overbook, or change the dates by hand.'); }
          if (level === 'ok' || level === 'warn') for (let x = d.arrive; x < d.depart; x = addDays(x, 1)) avail.set(d.type + x, (avail.get(d.type + x) || 0) + 1);
        }
      }
    }
    const who = kind === 'companies' ? d.name : (d.last || '') + (d.first ? ', ' + d.first : '');
    if (msgs.length) problems.push({ line, name: who, level, msgs: msgs.join(' ') });
    rows.push({ line, level, name: who, d });
  });
  const count = lv => rows.filter(r => r.level === lv).length;
  return { kind, headers: t.headers, map, total: rows.length, ok: count('ok') + count('warn'), warn: count('warn'), skipped: count('skip'), errors: count('error'), problems: problems.slice(0, 300), problemsMore: Math.max(0, problems.length - 300),
    unknownTypes: [...unknown.entries()].map(([value, n]) => ({ value, count: n })), sample: rows.filter(r => r.level === 'ok' || r.level === 'warn').slice(0, 5).map(r => r.d), rowsOk: rows.filter(r => r.level === 'ok' || r.level === 'warn') };
}
function existing(core, kind) {
  const keys = new Set(), names = new Set(), confs = new Set();
  if (kind === 'companies') for (const x of core.companies()) names.add(String(x.name || '').toLowerCase());
  if (kind === 'guests') {
    const add = g => { const em = String(g.email || '').toLowerCase().trim(); if (em) keys.add('e:' + em); if (g.last) keys.add('n:' + (String(g.last).trim() + '|' + String(g.first || '').trim() + '|' + digits(g.phone).slice(-10)).toLowerCase()); };
    for (const x of core.rows('SELECT data FROM profiles')) add(JSON.parse(x.data)); for (const m of core.members()) add(m);
    for (const x of core.rows("SELECT data FROM res WHERE status IN ('reserved','inhouse','out')")) { const r = JSON.parse(x.data); if (!r.erased) add(r); }
  }
  if (kind === 'reservations') for (const x of core.rows('SELECT data FROM res WHERE data LIKE ?', '%"oldConf":%')) { const r = JSON.parse(x.data); if (r.oldConf) confs.add(String(r.oldConf).toLowerCase()); }
  return { keys, names, confs };
}

/* ---------- ops ---------- */
const presetList = () => PRESETS.map(p => ({ id: p.id, name: p.name, hint: p.hint }));
export function info(core, c) {
  return { presets: presetList(), fields: Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k, v.map(f => ({ k: f.k, label: f.label, need: f.need }))])), types: c.types.map(t => ({ code: t.code, name: t.name })), limits: LIMIT,
    history: core.rows('SELECT id, data FROM imports ORDER BY id DESC LIMIT 20').map(x => { const d = JSON.parse(x.data); return { id: x.id, at: d.at, by: d.by, kind: d.kind, file: d.file, preset: d.preset, created: d.created, undone: d.undone || 0, undoNote: d.undoNote || '' }; }) };
}
// step 1: read the file, say how the columns were matched
export function headers(core, c, a) {
  const kind = clip(a.kind, 20); if (!FIELDS[kind]) throw err(400, 'Pick what you are importing.'); const t = csvParse(a.text); if (!t.headers.length || !t.rows.length) throw err(400, 'That file has no rows. Save the export as CSV with a header row and try again.');
  return { headers: t.headers, rows: t.rows.length, sample: t.rows.slice(0, 3), map: autoMap(kind, t.headers, a.preset), fields: FIELDS[kind].map(f => ({ k: f.k, label: f.label, need: f.need })), types: c.types.map(x => ({ code: x.code, name: x.name })) };
}
export function preview(core, c, a) { const r = check(core, c, a); const { rowsOk, ...out } = r; return out; }
// step 3: import every row that passed. Returns the import id (for Undo).
export function run(core, c, a, me) {
  const r = check(core, c, a); if (!r.ok) throw err(400, 'There is nothing to import: every row has a problem or is a duplicate. Look at the list of problems and try again.');
  const who = { username: me.username, name: me.name, role: me.role, internal: true }, ids = [], problems = r.problems.filter(p => p.level === 'error' || p.level === 'skip').length; let created = 0; const failed = [];
  const file = clip(a.file, 80) || 'upload.csv', batch = core.one('SELECT COALESCE(MAX(id),0)+1 n FROM imports').n;
  for (const row of r.rowsOk) {
    const d = row.d;
    try {
      if (r.kind === 'guests') { core.sql.exec('INSERT INTO profiles(data) VALUES(?)', JSON.stringify({ ...d, name: undefined, at: now(), importId: batch })); ids.push(core.one('SELECT MAX(id) n FROM profiles').n); }
      else if (r.kind === 'companies') { core.sql.exec('INSERT INTO companies(data) VALUES(?)', JSON.stringify({ ...d, type: 'company', importId: batch })); ids.push(core.one('SELECT MAX(id) n FROM companies').n); }
      else {
        const co = d.company ? core.companies().find(x => String(x.name).toLowerCase() === d.company.toLowerCase()) : null;
        const x = core.resSave({ otaOk: true, last: d.last, first: d.first, email: d.email, phone: d.phone, arrive: d.arrive, depart: d.depart, type: d.type, adults: d.adults, children: d.children, ...(d.rate != null ? { rate: d.rate } : {}), source: d.source, guarantee: 'Imported', market: 'Import', notes: d.notes, ...(co ? { companyId: co.id } : d.company ? { company: d.company } : {}), oversell: !!a.overbook, dnrOk: !!a.dnrOk }, who, c);
        const res = core.getRes(x.id); res.oldConf = d.oldConf; res.importId = batch; res.history.push({ at: now(), by: me.username, what: 'Imported from "' + file + '". Old confirmation # ' + d.oldConf }); core.putRes(res); ids.push(x.id);
      }
      created++;
    } catch (e) { if (!e.code) throw e; failed.push({ line: row.line, name: row.name, level: 'error', msgs: e.message }); }
  }
  core.sql.exec('INSERT INTO imports(data) VALUES(?)', JSON.stringify({ id: batch, at: now(), by: me.username, kind: r.kind, file, preset: clip(a.preset, 20), created, skipped: r.skipped, errors: r.errors + failed.length, ids }));
  core.log(me.username, 'import ' + r.kind + ': ' + created + ' added from ' + file);
  return { importId: core.one('SELECT MAX(id) n FROM imports').n, batch, created, skipped: r.skipped, errors: r.errors + failed.length, problems: r.problems.concat(failed).slice(0, 300) };
}
// Undo: removes what the import added and nobody has used since. A reservation that was checked in, cancelled, has charges or was changed into another status is kept and listed.
export function undo(core, c, a, me) {
  const row = core.one('SELECT id, data FROM imports WHERE id=?', Number(a.id) || 0); if (!row) throw err(404, 'That import was not found.'); const d = JSON.parse(row.data); if (d.undone) throw err(409, 'That import was already undone.');
  let removed = 0; const kept = [];
  for (const id of d.ids) {
    if (d.kind === 'guests') { core.sql.exec('DELETE FROM profiles WHERE id=?', id); removed++; }
    else if (d.kind === 'companies') { const co = core.company(id); if (!co) continue; if (core.one('SELECT 1 x FROM ar WHERE company=? LIMIT 1', id) || core.rows('SELECT data FROM res WHERE data LIKE ?', '%"companyId":' + id + '%').some(x => JSON.parse(x.data).companyId === id)) kept.push(co.name + ': it is used by a reservation or has a balance'); else { core.sql.exec('DELETE FROM companies WHERE id=?', id); removed++; } }
    else { const x = core.one('SELECT data FROM res WHERE id=?', id); if (!x) continue; const r = JSON.parse(x.data); const nm = r.last + (r.first ? ', ' + r.first : '');
      if (r.status !== 'reserved') kept.push(nm + ' (' + r.oldConf + '): it is now ' + r.status); else if (core.one('SELECT 1 x FROM lines WHERE res=? LIMIT 1', id)) kept.push(nm + ' (' + r.oldConf + '): it has charges or payments'); else { core.dropRes(r); removed++; } }
  }
  d.undone = now(); d.undoBy = me.username; d.undoNote = removed + ' removed' + (kept.length ? ', ' + kept.length + ' kept' : ''); core.sql.exec('UPDATE imports SET data=? WHERE id=?', JSON.stringify(d), row.id);
  core.log(me.username, 'undo import ' + row.id + ': ' + d.undoNote); return { removed, kept };
}
// Imported guest profiles, found by the Find box.
export function findProfiles(core, q) {
  const s = String(q || '').trim().toLowerCase(), dg = digits(s); if (s.length < 2) return [];
  return core.rows('SELECT id, data FROM profiles ORDER BY id DESC LIMIT 5000').map(x => ({ id: x.id, ...JSON.parse(x.data) })).filter(p => (p.last + ' ' + p.first).toLowerCase().includes(s) || (p.first + ' ' + p.last).toLowerCase().includes(s) || (p.email || '').toLowerCase().includes(s) || (dg.length >= 4 && digits(p.phone).includes(dg)) || (p.oldId || '').toLowerCase() === s).slice(0, 30);
}
