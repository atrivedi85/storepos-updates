// Hotel Desk: catch up a hotel from a photo or a pasted report (owner, Dec 4: Evansville had only 16 of 46 occupied rooms in Hotel Desk,
// and its cash was not entered). A manager takes a photo of the old system's in-house list / paper log, or copies the text of a report and
// pastes it. The AI PC turns it into rows (room, guest, dates, rate, what was paid and how). THIS FILE ONLY READS AND CHECKS: the rows come
// back to the screen, the manager corrects them, ticks the ones to add and presses "Add". The screen then uses the ordinary operations
// (make the reservation, check in, post the payment), so every rule of the hotel still applies. Nothing is saved here.
// Plain rules also read simple pasted lines ("177 SMITH, JOHN 12/01 12/08 50.00 350.01 CASH") when the AI PC is off.
import { addDays, clip, err } from './hotel-rules.js';

const isDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z'));
const tidy = v => { v = String(v || '').trim().replace(/\s+/g, ' '); return v && v === v.toUpperCase() && /[A-Z]/.test(v) ? v.toLowerCase().replace(/(^|[\s'’.-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : v; };
// "12/01", "12/1/26", "2026-12-01", "Dec 1" -> YYYY-MM-DD near the business date
export function dateOf(v, bdate) {
  v = String(v == null ? '' : v).trim(); if (!v) return ''; if (isDate(v)) return v;
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }; let m, y, mo, d;
  if ((m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/.exec(v))) { mo = +m[1]; d = +m[2]; y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : 0; }
  else if ((m = /^([a-z]{3})[a-z]*\.? (\d{1,2})(?:,? (\d{4}))?$/i.exec(v))) { mo = MON[m[1].toLowerCase()]; d = +m[2]; y = m[3] ? +m[3] : 0; } else return '';
  if (!mo || mo > 12 || !d || d > 31) return '';
  const by = +bdate.slice(0, 4), pick = yy => String(yy) + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  if (y) return isDate(pick(y)) ? pick(y) : '';
  const c = [by - 1, by, by + 1].map(pick).filter(isDate).sort((a, b) => Math.abs(Date.parse(a) - Date.parse(bdate)) - Math.abs(Date.parse(b) - Date.parse(bdate))); return c[0] || '';
}
const cents = v => { const n = Math.round(Number(String(v == null ? '' : v).replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1')) * 100); return Number.isFinite(n) && Math.abs(n) < 10000000 ? n : 0; };
const PAYW = [['CA', /\bcash\b/i], ['VI', /\bvisa\b|\bvi\b/i], ['MC', /\bmaster ?card\b|\bmc\b/i], ['AX', /\bamex\b|american express|\bax\b/i], ['DS', /\bdiscover\b|\bds\b/i], ['CK', /\bcheck\b|\bck\b|\bcheque\b/i]];
function payCode(c, s) { s = String(s || ''); const codes = (c.codes || []).filter(k => ['CASH', 'CRED'].includes(k.type) && !['GR', 'PO'].includes(k.code)); for (const k of codes) if (s.toLowerCase().includes(k.name.toLowerCase()) || s.trim().toUpperCase() === k.code) return k.code; for (const [code, re] of PAYW) if (re.test(s) && codes.some(k => k.code === code)) return code; return ''; }

// one row, checked: anything that is not right is dropped and a note says what to fix
export function cleanRow(c, x) {
  x = x && typeof x === 'object' ? x : {}; const rooms = new Map((c.rooms || []).map(r => [String(r.no).toUpperCase(), r]));
  const rm = rooms.get(String(x.room == null ? '' : x.room).replace(/^#/, '').trim().toUpperCase()); let first = tidy(x.first), last = tidy(x.last);
  if (!last && x.name) { const n = String(x.name).trim(); if (n.includes(',')) { last = tidy(n.split(',')[0]); first = first || tidy((n.split(',')[1] || '').trim().split(' ')[0]); } else { const p = n.split(/\s+/); last = tidy(p[p.length - 1]); first = first || tidy(p.length > 1 ? p[0] : ''); } }
  const arrive = dateOf(x.arrive, c.bdate), depart0 = dateOf(x.depart, c.bdate), nights = Math.round(Number(x.nights) || 0);
  const depart = depart0 && arrive && depart0 > arrive ? depart0 : arrive && nights > 0 && nights < 400 ? addDays(arrive, nights) : '';
  const row = { room: rm ? rm.no : '', type: rm ? rm.type : '', last: clip(last, 60), first: clip(first, 60), arrive, depart, rate: Math.max(0, cents(x.rate)), paid: Math.max(0, cents(x.paid)), method: payCode(c, x.method), phone: clip(String(x.phone || '').replace(/[^\d+() -]/g, ''), 30), notes: [] };
  if (!row.room) row.notes.push(x.room ? 'Room "' + clip(x.room, 10) + '" is not a room here' : 'No room');
  if (!row.last) row.notes.push('No last name'); if (!row.arrive) row.notes.push('No arrival date'); if (!row.depart) row.notes.push('No departure date');
  if (row.paid && !row.method) row.notes.push('Paid how?');
  return row;
}
// plain rules for pasted lines: room first, then the name, then dates, then money (the last word that is a payment type is "how")
export function parseLines(c, text) {
  const out = []; const rooms = new Set((c.rooms || []).map(r => String(r.no).toUpperCase()));
  for (const raw of String(text || '').split(/\r?\n/).slice(0, 300)) {
    const line = raw.replace(/\t/g, ' ').trim(); if (!line) continue; const words = line.split(/\s+/); const room = words.find(w => rooms.has(w.replace(/^#/, '').toUpperCase())); if (!room) continue;
    const dates = line.match(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b/g) || []; const rest = line.replace(room, ' ').replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b/g, ' ');
    const money = (rest.match(/\$?\(?\d{1,5}\.\d{2}\)?/g) || []).map(cents); const name = (rest.match(/[A-Za-z][A-Za-z'’-]+(?:,\s*[A-Za-z][A-Za-z'’-]+)?(?:\s+[A-Za-z][A-Za-z'’-]+)?/) || [''])[0];
    const nm = PAYW.some(([, re]) => re.test(name)) ? '' : name;
    out.push(cleanRow(c, { room, name: nm, arrive: dates[0], depart: dates[1], rate: money.length > 1 ? money[0] / 100 : '', paid: money.length ? money[money.length - 1] / 100 : '', method: line }));
  }
  return out;
}
const parseJson = t => { t = String(t || ''); try { return JSON.parse(t); } catch (e) { const m = /\[[\s\S]*\]|\{[\s\S]*\}/.exec(t); if (m) { try { return JSON.parse(m[0]); } catch (x) { /* none */ } } return null; } };

export function prepare(core, c, me, b, picture, limited) {
  if (!(me.master || ['owner', 'manager'].includes(me.role))) throw err(403, 'Catching up from a report is for the owner or a manager.');
  if (limited(core, 'ai:catchup', 10, 60e3)) throw err(429, 'Too many tries this minute. Wait a moment.');
  const text = clip(b.text, 12000); let image = null; if (b.image) { const p = picture(b.image, 3000000, 'report photo'); if (p.mime !== 'image/jpeg') throw err(400, 'The photo must be a JPEG picture.'); image = p.data; }
  if (!image && !text.trim()) throw err(400, 'Take a photo of the report, or paste its text.');
  core.log(me.username, 'Catch up: asked the AI PC to read ' + (image ? 'a report photo' : 'pasted text'));
  return { status: 200, json: { ok: true }, task: { kind: 'catchupRead', image, text } };
}
const ASK = 'This is a hotel report (a list of guests staying in rooms). Turn EVERY guest line into JSON. Reply with ONLY a JSON array and no other words, like ' +
  '[{"room":"177","name":"SMITH, JOHN","arrive":"12/01/2026","depart":"12/08/2026","nights":7,"rate":50.00,"paid":350.01,"method":"Cash","phone":""}]. ' +
  'room: the room number. name: as printed. arrive / depart: dates as printed. rate: the price per night if shown. paid: money the guest paid if shown. method: how they paid (Cash, Visa, Master Card ...). Leave out anything you cannot see. Never invent a value. Never copy a full card number.';
export async function run(core, task, aiFn, fail) {
  const c = core.cfg(); let rows = [], how = '';
  if (task.text && !task.image) { rows = parseLines(c, task.text); how = 'rules'; }
  if (typeof aiFn === 'function') {
    try {
      let text = task.text || '';
      if (task.image) { const v = await aiFn('vision', { image: task.image, hint: 'This is a hotel report or guest list. Read every line of the table: room, guest name, arrival, departure, rate, amount paid, payment type. Use the room number as the label of each field and the rest of the line as the value.' }); text = [v.title, v.summary, ...(Array.isArray(v.fields) ? v.fields.slice(0, 200).map(f => (f && f.label) + ': ' + (f && f.value)) : [])].filter(Boolean).join('\n'); }
      const a = await aiFn('text', { question: ASK, context: 'TODAY: ' + c.bdate + '\nROOMS: ' + (c.rooms || []).map(r => r.no).join(' ') + '\nREPORT:\n' + clip(text, 11000) }), j = parseJson(a && a.answer), list = Array.isArray(j) ? j : j && Array.isArray(j.rows) ? j.rows : [];
      const ai = list.slice(0, 300).map(x => cleanRow(c, x)).filter(r => r.room || r.last); if (ai.length >= rows.length) { rows = ai; how = 'ai'; }
    } catch (e) { if (!rows.length) return fail(e); }
  } else if (!rows.length) return fail({ off: true });
  const busy = new Set(core.activeRes().filter(r => r.status === 'inhouse' && r.room).map(r => r.room));
  for (const r of rows) if (r.room && busy.has(r.room)) r.notes.push('Room ' + r.room + ' already has a guest checked in in Hotel Desk (maybe already entered)');
  // the card number rule: never keep a long run of digits
  for (const r of rows) for (const k of ['last', 'first', 'phone']) r[k] = String(r[k] || '').replace(/(?:\d[ -]?){13,19}/g, '');
  return { ok: true, rows, how, bdate: c.bdate, count: rows.length };
}
