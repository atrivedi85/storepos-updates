// Hotel Desk reports: small helpers shared by hotel-reports.js and hotel-reports2.js.
// Every report returns a "document": { title, sub, blocks:[...] }. A block is one of
//   { type:'table', heading, cols:[{h,k}], rows:[[...]], foot:[...]|null, note }   (k: t text, n whole number, $ cents, % percent, d date, dt time stamp)
//   { type:'kv', heading, rows:[[label, value, k]] }      { type:'cards', rows:[[label, value, k, sub]] }      { type:'note', text }
// The screen draws any document the same way, makes the CSV from its tables and prints it. Money is always in cents.
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const nightsBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
export const isDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z'));
export function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
export const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
export const col = (h, k) => ({ h, k: k || 't' });
export const table = (heading, cols, rows, foot, note) => ({ type: 'table', heading: heading || '', cols: cols.map(x => typeof x === 'string' ? col(x) : Array.isArray(x) ? col(x[0], x[1]) : x), rows, foot: foot || null, note: note || '' });
export const kv = (heading, rows) => ({ type: 'kv', heading: heading || '', rows });
export const cards = rows => ({ type: 'cards', rows });
export const note = text => ({ type: 'note', text });
export const doc = (title, sub, blocks, o) => ({ title, sub: sub || '', blocks: blocks.filter(Boolean), ...(o || {}) });
export const pct = (a, b) => b > 0 ? Math.round(a / b * 10000) / 100 : 0;
export const per = (a, b) => b > 0 ? Math.round(a / b) : 0;
export const gname = r => (r.last || '') + (r.first ? ', ' + r.first : '');
export const usd = v => (v < 0 ? '-' : '') + '$' + (Math.abs(v) / 100).toFixed(2);
export const monthOf = d => d.slice(0, 7);
export const monthEnd = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10);
export const sum = (l, f) => l.reduce((s, x) => s + (f ? f(x) : x), 0);
export function localDate(ms, tz) { try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC' }).format(new Date(ms)); } catch (e) { return new Date(ms).toISOString().slice(0, 10); } }
// The dates the person asked for. `max` is the longest range allowed (days).
export function span(q, c, o) {
  o = o || {}; const dflt = o.def || c.bdate;
  const from = isDate(q.from) ? q.from : (o.defFrom || dflt), to = isDate(q.to) && q.to >= from ? q.to : (o.single ? from : (o.defTo || (from > c.bdate ? from : c.bdate)));
  const lim = o.max || 400; if (nightsBetween(from, to) + 1 > lim) throw err(400, 'Pick ' + lim + ' days or fewer for this report.');
  return { from, to };
}
// What the reservation is worth for the nights in [from, to) (the whole stay when no dates are given).
export function roomValue(core, r, from, to) { let t = 0; const a = from && from > r.arrive ? from : r.arrive, b = to && to < r.depart ? to : r.depart; for (let d = a; d < b; d = addDays(d, 1)) t += core.nightRate(r, d); return r.dayUse && !from ? (r.rate || 0) : t; }
export const resOf = (core, sql, ...p) => core.rows('SELECT data FROM res WHERE ' + sql, ...p).map(x => JSON.parse(x.data));
export function typeOfRoom(c, no) { const r = (c.rooms || []).find(x => x.no === no); return r ? r.type : ''; }
export const codeNames = c => { const m = {}; for (const k of c.codes) m[k.code] = k.name; for (const t of c.taxes || []) m[t.code] = t.name; return m; };
export const dowName = d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d + 'T00:00:00Z').getUTCDay()];
export const COLS_TOT = (label, vals) => [label].concat(vals);

export const bizSource = (r, by) => {
  if (by === 'company') return r.companyId || r.company ? (r.company || 'Company #' + r.companyId) : '(no company)';
  if (by === 'agent') return r.commission && r.agentId ? r.commission.who : '(no travel agent)';
  if (by === 'channel') return r.channel ? (r.channel === 'web' ? 'Website' : (r.source || r.channel)) : 'Booked by staff';
  if (by === 'source') return String(r.source || '(not recorded)').replace(/^Website: .*/, 'Website');
  if (r.agentId) return 'Travel agent: ' + (r.commission ? r.commission.who : '');
  if (r.channel === 'web' || /^Website/i.test(r.source || '')) return 'Website';
  if (r.channel) return r.source || r.channel;
  if (/walk/i.test(r.source || '')) return 'Walk-in';
  if (r.companyId || r.company) return 'Company';
  return r.source || 'Phone / front desk (no source)';
};
const adjKind = l => /^VOID:/.test(l.comment || '') ? (l.pay ? 'Payment reversal' : 'Void') : /^ADJ:/.test(l.comment || '') ? 'Adjustment / allowance' : l.code === 'PO' ? 'Cash paid out' : l.code === 'GR' || /refund/i.test(l.descr || '') ? 'Refund' : '';
export function voidRows(core, c, from, to) {
  const PAYK = ['CASH', 'CRED', 'AREC', 'GFTCRD'], payCodes = new Set(c.codes.filter(k => PAYK.includes(k.type) || ['GR', 'PO'].includes(k.code)).map(k => k.code)), out = [];
  for (const l of core.rows("SELECT l.*, r.room, r.name, json_extract(r.data,'$.conf') conf FROM lines l LEFT JOIN res r ON r.id=l.res WHERE l.bdate>=? AND l.bdate<=? AND l.par='' AND (substr(l.comment,1,5)='VOID:' OR substr(l.comment,1,4)='ADJ:' OR l.code IN ('PO','GR') OR lower(l.descr) LIKE '%refund%' OR (l.rsn<>'' AND l.rsn IS NOT NULL)) ORDER BY l.id LIMIT 20000", from, to)) { l.pay = payCodes.has(l.code); const kind = adjKind(l); if (kind) out.push({ ...l, kind }); }
  return out;
}
