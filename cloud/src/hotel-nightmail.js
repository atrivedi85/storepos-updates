// Hotel Desk: the nightly audit report by e-mail (owner's request, Dec 4 2026, from the old system's "Night Audit" PDF).
// When a night audit closes a business date (by hand or the automatic one), the hotel's report for that date goes by e-mail to the
// addresses in Setup (config.auditMail, up to 5). It can also be sent again for any audited date from Night Audit History.
// Sections, like the old report: Room Charges (per room), Complimentary / no charge, Daily Sales, Receipts by pay method with the
// clerk who took them, totals by clerk and by method, Misc. Charges, Adjustments and Edits, Room Status and Guests (Pax).
// Everything is read from what is posted for that business date, so a payment posted later for that date shows in a re-sent copy.

import * as AC from './hotel-auditcheck.js';
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const usd = v => (v < 0 ? '(' : '') + (Math.abs(v || 0) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (v < 0 ? ')' : '');
const mdy = d => d ? d.slice(5, 7) + '/' + d.slice(8, 10) + '/' + d.slice(0, 4) : '';
const PAY = ['CASH', 'CRED', 'AREC', 'GFTCRD'];
export const MAX_TO = 5;

// Up to 5 addresses, comma or space separated; anything that is not an e-mail address is refused.
export function cleanList(v) {
  const list = String(v || '').split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
  for (const x of list) if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x) || x.length > 120) throw Object.assign(new Error('"' + x + '" is not an e-mail address.'), { code: 400 });
  if (list.length > MAX_TO) throw Object.assign(new Error('At most ' + MAX_TO + ' e-mail addresses.'), { code: 400 });
  return [...new Set(list.map(x => x.toLowerCase()))].join(', ');
}

export function build(core, c, date) {
  if (!isDate(date)) throw Object.assign(new Error('Pick a date.'), { code: 400 });
  const tz = core.hotelTz || 'America/Chicago', tm = at => { try { return new Date(at).toLocaleString('en-US', { timeZone: tz, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  const codes = c.codes || [], codeOf = x => codes.find(k => k.code === x) || {}, taxCodes = new Set((c.taxes || []).map(t => t.code));
  const roomCodes = new Set(codes.filter(k => k.type === 'ROOM').map(k => k.code));
  const lines = core.rows('SELECT * FROM lines WHERE bdate=? ORDER BY id', date);
  const resIds = [...new Set(lines.map(l => l.res))], resMap = {};
  for (const id of resIds) { const x = core.one('SELECT data FROM res WHERE id=?', id); if (x) resMap[id] = JSON.parse(x.data); }
  const stays = core.rows("SELECT data FROM res WHERE status IN ('inhouse','out') AND arrive<=? AND depart>? ORDER BY room LIMIT 2000", date, date).map(x => JSON.parse(x.data)).filter(r => !r.dayUse);
  for (const r of stays) resMap[r.id] = resMap[r.id] || r;
  const nm = r => r ? ((r.last || '') + (r.first ? ', ' + r.first : '')).toUpperCase() : '';
  const ciBy = r => { const h = (r && r.history || []).find(x => /^Checked in/.test(String(x.what || ''))); return h ? h.by : ''; };
  const rateType = r => r.wk ? 'Weekly' : r.sp ? 'Short stay' : r.groupId ? 'Group' : r.companyId ? 'Company' : r.rateManual ? 'Typed' : 'Daily';
  const normal = r => { try { return core.rateFor(c, r.type, date, Math.max(1, Math.round((Date.parse(r.depart) - Date.parse(r.arrive)) / 864e5)), Math.round((Date.parse(date) - Date.parse(r.arrive)) / 864e5)); } catch (e) { return 0; } };

  // Room charges: each room line of the date with the taxes posted right after it
  const roomRows = [], seen = new Set();
  lines.forEach((l, i) => {
    if (!roomCodes.has(l.code) || l.par || l.amount <= 0) return; let tax = 0;
    for (let j = i + 1; j < lines.length && lines[j].res === l.res && lines[j].par === l.code; j++) tax += lines[j].amount;
    const r = resMap[l.res] || {}, n = normal(r); seen.add(l.res);
    roomRows.push({ room: r.room || '', type: r.type || '', conf: r.conf || '', guest: nm(r), source: r.source || '', rt: rateType(r), normal: n, rate: l.amount, tax, total: l.amount + tax, company: r.company || '', varPct: n ? Math.round((l.amount - n) / n * 10000) / 100 : 0, by: ciBy(r), code: l.code });
  });
  roomRows.sort((a, b) => String(a.room).localeCompare(String(b.room), 'en', { numeric: true }));
  const comp = stays.filter(r => r.status === 'inhouse' || r.depart > date).filter(r => !seen.has(r.id)).map(r => ({ room: r.room || '', type: r.type || '', conf: r.conf || '', guest: nm(r), source: r.source || '', rt: rateType(r), normal: normal(r), by: ciBy(r) }));

  // Daily sales
  const S = { room: 0, extra: 0, roomTax: 0, extraTax: 0, adj: 0 };
  for (const l of lines) {
    const k = codeOf(l.code); if (PAY.includes(k.type) || k.type === 'ADMIN') continue;
    if (taxCodes.has(l.code) && l.par) { if (roomCodes.has(l.par)) S.roomTax += l.amount; else S.extraTax += l.amount; continue; }
    if (l.amount < 0) S.adj += l.amount; else if (roomCodes.has(l.code)) S.room += l.amount; else S.extra += l.amount;
  }
  S.total = S.room + S.extra + S.roomTax + S.extraTax + S.adj;

  // Receipts (payments and refunds of the date), by pay method, with the clerk who posted them
  const pays = lines.filter(l => PAY.includes(codeOf(l.code).type)).map(l => { const r = resMap[l.res] || {}; return { method: codeOf(l.code).name || l.code, room: r.room || '', guest: nm(r), conf: r.conf || '', amount: -l.amount, user: l.user || '', at: tm(l.at), remark: l.comment || '' }; });
  const byMethod = {}, byUser = {}; for (const p of pays) { (byMethod[p.method] = byMethod[p.method] || []).push(p); byUser[p.user] = (byUser[p.user] || 0) + p.amount; }
  const payTotal = pays.reduce((s, p) => s + p.amount, 0);
  const misc = lines.filter(l => { const k = codeOf(l.code); return !roomCodes.has(l.code) && !l.par && !PAY.includes(k.type) && k.type !== 'ADMIN' && l.amount > 0; }).map(l => { const r = resMap[l.res] || {}; return { room: r.room || '', guest: nm(r), what: codeOf(l.code).name || l.code, amount: l.amount, user: l.user || '', at: tm(l.at), remark: l.comment || '' }; });
  const edits = lines.filter(l => /^(ADJ:|EDIT #)/.test(String(l.comment || ''))).map(l => { const r = resMap[l.res] || {}; return { room: r.room || '', guest: nm(r), what: codeOf(l.code).name || l.descr || l.code, amount: l.amount, user: l.user || '', at: tm(l.at), remark: l.comment || '' }; });

  // Room status and guests
  const occ = stays.filter(r => r.arrive <= date && r.depart > date), total = (c.rooms || []).length;
  const arrivals = stays.filter(r => r.arrive === date).length, departed = core.rows("SELECT data FROM res WHERE status='out' AND depart=?", date).length;
  let ooo = 0; try { ooo = core.rows('SELECT room FROM blocks WHERE start<=? AND end>?', date, date).length; } catch (e) { /* none */ }
  const adults = occ.reduce((s, r) => s + (r.adults || 0), 0), kids = occ.reduce((s, r) => s + (r.children || 0), 0);
  const pax = {}; for (const r of occ) { const t = rateType(r); pax[t] = pax[t] || { a: 0, k: 0 }; pax[t].a += r.adults || 0; pax[t].k += r.children || 0; }

  // ---- HTML ----
  const th = 'style="text-align:left;padding:4px 6px;border-bottom:1px solid #999;font-size:12px;color:#444;background:#f2f3f5"', thr = th.replace('left', 'right');
  const td = 'style="padding:3px 6px;border-bottom:1px solid #eee;font-size:12px"', tdr = td.replace('"', '"text-align:right;').replace('style="text-align:right;padding', 'style="text-align:right;padding');
  const T = (head, rows, foot) => `<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;margin:4px 0 14px">` + `<tr>${head.map(h => `<th ${/^#/.test(h) ? thr : th}>${esc(h.replace(/^#/, ''))}</th>`).join('')}</tr>`
    + rows.map(r => `<tr>${r.map((v, i) => `<td ${/^#/.test(head[i]) ? tdr : td}>${v}</td>`).join('')}</tr>`).join('') + (foot ? `<tr>${foot.map((v, i) => `<td ${/^#/.test(head[i]) ? tdr : td}><b>${v}</b></td>`).join('')}</tr>` : '') + '</table>';
  const H = t => `<h3 style="font:600 15px Arial,sans-serif;margin:18px 0 4px;border-bottom:2px solid #1a73e8;padding-bottom:3px">${esc(t)}</h3>`;
  const sum = (a, k) => a.reduce((s, x) => s + (x[k] || 0), 0);
  let h = `<div style="font-family:Arial,sans-serif;color:#111;max-width:1000px"><h2 style="margin:0">${esc(c.name)} Night Audit</h2><div style="color:#555;margin:2px 0 10px">Business date ${mdy(date)}</div>`;
  h += H('Room Charges') + T(['Room', 'Type', 'Folio', 'Guest', 'Source', 'Rate Type', '#Normal Rate', '#Charged', '#Tax', '#Total', 'Company', '#Var %', 'Checked in by'],
    roomRows.map(x => [esc(x.room), esc(x.type), esc(x.conf), esc(x.guest), esc(x.source), esc(x.rt), usd(x.normal), usd(x.rate), usd(x.tax), usd(x.total), esc(x.company), x.varPct.toFixed(2), esc(x.by)]),
    ['Total', '', '', roomRows.length + ' rooms', '', '', usd(sum(roomRows, 'normal')), usd(sum(roomRows, 'rate')), usd(sum(roomRows, 'tax')), usd(sum(roomRows, 'total')), '', '', '']);
  if (comp.length) h += H('Complimentary / No Room Charge') + T(['Room', 'Type', 'Folio', 'Guest', 'Source', 'Rate Type', '#Normal Rate', 'Checked in by'], comp.map(x => [esc(x.room), esc(x.type), esc(x.conf), esc(x.guest), esc(x.source), esc(x.rt), usd(x.normal), esc(x.by)]), ['Total', '', '', comp.length + ' rooms', '', '', usd(sum(comp, 'normal')), '']);
  h += H('Daily Sales') + T(['#Room Charges', '#Extra Charges', '#Room Tax', '#Extra Tax', '#Adjustments', '#Total Sales'], [[usd(S.room), usd(S.extra), usd(S.roomTax), usd(S.extraTax), usd(S.adj), '<b>' + usd(S.total) + '</b>']]);
  h += H('Receipts - Detail');
  if (!pays.length) h += '<p style="color:#b3261e;font-size:13px">No payments were posted for this business date.</p>';
  for (const [m, list] of Object.entries(byMethod)) h += `<div style="font:600 13px Arial;margin:8px 0 2px">Pay method: ${esc(m)}</div>` + T(['Room', 'Folio', 'Guest', '#Amount', 'User', 'Entered on', 'Remark'], list.map(p => [esc(p.room), esc(p.conf), esc(p.guest), usd(p.amount), esc(p.user), esc(p.at), esc(p.remark)]), ['Total', '', '', usd(sum(list, 'amount')), '', '', '']);
  if (pays.length) h += H('Receipts - Summary') + `<table style="width:100%"><tr><td style="vertical-align:top;width:50%">` + T(['User', '#Amount'], Object.entries(byUser).map(([u, v]) => [esc(u), usd(v)]), ['Total', usd(payTotal)]) + `</td><td style="vertical-align:top">` + T(['Pay Method', '#Amount'], Object.entries(byMethod).map(([m, l]) => [esc(m), usd(sum(l, 'amount'))]), ['Total', usd(payTotal)]) + '</td></tr></table>';
  if (misc.length) h += H('Misc. Charges') + T(['Room', 'Guest', 'Charge', '#Amount', 'User', 'Entered on', 'Remark'], misc.map(x => [esc(x.room), esc(x.guest), esc(x.what), usd(x.amount), esc(x.user), esc(x.at), esc(x.remark)]), ['Total', '', '', usd(sum(misc, 'amount')), '', '', '']);
  if (edits.length) h += H('Adjustments and Line Edits') + T(['Room', 'Guest', 'Line', '#Amount', 'User', 'Entered on', 'Remark'], edits.map(x => [esc(x.room), esc(x.guest), esc(x.what), usd(x.amount), esc(x.user), esc(x.at), esc(x.remark)]));
  h += H('Room Status') + T(['#Total Rooms', '#Occupied', '#Arrivals', '#Departed', '#Vacant', '#Out of Order', '#Occupancy %'], [[total, occ.length, arrivals, departed, Math.max(0, total - occ.length - ooo), ooo, total ? (occ.length / total * 100).toFixed(1) : '0.0']]);
  h += H('Guests (Pax)') + T(['Rate Type', '#Rooms', '#Adults', '#Children'], Object.entries(pax).map(([t, v]) => [esc(t), occ.filter(r => rateType(r) === t).length, v.a, v.k]), ['Total', occ.length, adults, kids]);
  // Things to check now (hotel-auditcheck.js), without arrivals and departures: the audit itself has just handled those
  let chk = { html: '', text: '' }; try { chk = AC.mailBlock(AC.checks(core, c).filter(x => !['arrival', 'departure', 'owes', 'outbal'].includes(x.kind)), esc); } catch (e) { /* the report is still sent */ }
  h += chk.html;
  h += `<p style="color:#777;font-size:11px;margin-top:16px">Sent by Hotel Desk after the night audit. Amounts in $. A payment posted later for this date shows in a copy sent again from Night Audit History.</p></div>`;

  // ---- plain text (for mail apps that do not show HTML) ----
  const t = [c.name + ' Night Audit · business date ' + mdy(date), '',
    'Rooms occupied: ' + occ.length + ' of ' + total + ' · Room charges ' + usd(S.room) + ' · Room tax ' + usd(S.roomTax) + ' · Extra ' + usd(S.extra) + ' · Total sales ' + usd(S.total),
    'Receipts: ' + (pays.length ? Object.entries(byMethod).map(([m, l]) => m + ' ' + usd(sum(l, 'amount'))).join(' · ') + ' · Total ' + usd(payTotal) : 'none posted'),
    'By clerk: ' + (Object.entries(byUser).map(([u, v]) => u + ' ' + usd(v)).join(' · ') || 'none'), '', chk.text, '', 'The full report with every room is in the HTML version of this e-mail.'].join('\n');
  return { subject: 'Night Audit · ' + c.name + ' · ' + mdy(date), html: h, text: t, rooms: roomRows.length, receipts: payTotal };
}

// The e-mails for one date: one per address (config.auditMail, or the address typed when sending again).
export function mails(core, c, date, to) {
  const list = String(to || c.auditMail || '').split(/[\s,;]+/).filter(Boolean).slice(0, MAX_TO); if (!list.length) return [];
  const r = build(core, c, date); return list.map(a => ({ to: a, subject: r.subject, text: r.text, html: r.html, fromName: c.name }));
}
