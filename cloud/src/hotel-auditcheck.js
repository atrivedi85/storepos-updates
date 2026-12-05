// Hotel Desk: "Fix before the night audit" (owner, Dec 4). PLAIN RULES, NO AI: a list of things that look wrong right now, each with the
// guest to open. Shown before the Night Audit runs (the desk can fix them or run it anyway), from Run → Before-audit check, and in the nightly e-mail.
// Read only. Never a card number: only the last 4 digits that are already printed on the folio.
const money = n => (n < 0 ? '-' : '') + '$' + (Math.abs(n) / 100).toFixed(2);
const nm = r => (r.last || '') + (r.first ? ', ' + r.first : '');
const who = r => (r.room ? 'Room ' + r.room + ' · ' : '') + nm(r);

export function checks(core, c) {
  const d = c.bdate, act = core.activeRes(), out = [], codes = c.codes || [], code = x => codes.find(k => k.code === x) || {};
  const add = (kind, r, text, go) => out.push({ kind, resId: r ? r.id : 0, room: r ? r.room || '' : '', guest: r ? nm(r) : '', text, go: go || 'res' });
  // 1. arrivals not checked in
  for (const r of act.filter(r => r.status === 'reserved' && r.arrive <= d)) add('arrival', r, who(r) + ': arriving ' + (r.arrive < d ? r.arrive + ' (late)' : 'today') + ' and not checked in. Check in or mark no show.');
  // 2. departures still in house
  for (const r of act.filter(r => r.status === 'inhouse' && r.depart <= d)) add('departure', r, who(r) + ': due out ' + (r.depart < d ? r.depart : 'today') + ' and still checked in. Check out or extend the stay.');
  // 3. in house with no room / more than one guest in a room
  const inh = act.filter(r => r.status === 'inhouse'), byRoom = {};
  for (const r of inh) { if (!r.room) add('noroom', r, nm(r) + ': checked in with no room.'); else (byRoom[r.room] = byRoom[r.room] || []).push(r); }
  for (const [rm, l] of Object.entries(byRoom)) if (l.length > 1) add('double', l[0], 'Room ' + rm + ' has ' + l.length + ' guests checked in: ' + l.map(nm).join(' and ') + '.');
  // 4. money
  const bal = new Map(core.rows("SELECT l.res, SUM(l.amount) n FROM lines l JOIN res r ON r.id=l.res WHERE r.status='inhouse' OR (r.status='out' AND r.depart>=?) GROUP BY l.res HAVING SUM(l.amount)<>0", d).map(x => [x.res, x.n]));
  for (const r of inh) { const b = bal.get(r.id) || 0; if (b > 0 && r.depart <= d) add('owes', r, who(r) + ': leaving and owes ' + money(b) + '.', 'folio'); }
  for (const r of core.rows("SELECT data FROM res WHERE status='out' AND depart>=?", d).map(x => JSON.parse(x.data))) { const b = bal.get(r.id) || 0; if (b) add('outbal', r, who(r) + ': checked out today with a balance of ' + money(b) + (b < 0 ? ' (the hotel owes the guest — refund?)' : '') + '.', 'folio'); }
  // 5. cash payments with a card's last 4 (the clerk probably picked the wrong payment type)
  const ids = inh.map(r => r.id).concat(core.rows("SELECT id FROM res WHERE status='out' AND depart>=?", d).map(x => x.id));
  if (ids.length) {
    const L = core.rows('SELECT id, res, code, amount, comment FROM lines WHERE res IN (' + ids.map(() => '?').join(',') + ')', ...ids), gone = new Set(L.map(l => (/^EDIT #(\d+):/.exec(l.comment || '') || [])[1]).filter(Boolean).map(Number));
    const seen = new Set(); for (const l of L) if (l.amount < 0 && code(l.code).type === 'CASH' && !['GR', 'PO'].includes(l.code) && /^(…|\.\.\.)\d{4}/.test(l.comment || '') && !gone.has(l.id) && !seen.has(l.res)) { seen.add(l.res); const r = inh.find(x => x.id === l.res) || core.getRes(l.res); add('cashcard', r, who(r) + ': a ' + money(-l.amount) + ' payment is posted as ' + (code(l.code).name || l.code) + ' but has a card\'s last 4 digits. Check how the guest paid.', 'folio'); }
  }
  // 6. rates: tax exempt with no reason, a price of 0 with no reason, weekly guests on the daily price
  for (const r of inh) {
    if (r.taxExempt && !String(r.exemptCert || '').trim() && !String(r.notes || '').match(/exempt/i)) add('exempt', r, who(r) + ': tax exempt with no certificate number or note.');
    const rate = r.rates && r.rates[d] != null ? r.rates[d] : r.rate; if (rate === 0 && !r.comp && !String(r.notes || '').match(/comp|free|owner/i)) add('zero', r, who(r) + ': tonight\'s rate is $0.00 with no note saying why.');
    const n = Math.round((Date.parse(r.depart) - Date.parse(r.arrive)) / 864e5); if (c.weeklyNights && n >= c.weeklyNights && !r.wk && !r.rateManual) { try { if (core.weeklyApplies(c, r.type, n)) add('weekly', r, who(r) + ': staying ' + n + ' nights but not on the weekly price.'); } catch (e) { /* no weekly price */ } }
  }
  return out;
}
export const KIND_NAMES = { arrival: 'Arrivals not checked in', departure: 'Due out, still checked in', noroom: 'Checked in with no room', double: 'Two guests in one room', owes: 'Leaving and owes money', outbal: 'Checked out with a balance', cashcard: 'Cash payment with a card number', exempt: 'Tax exempt with no reason', zero: '$0 rate with no reason', weekly: 'Weekly guest on the daily price' };
// for the nightly e-mail: a short HTML block and plain text lines ('' when all is well)
export function mailBlock(list, esc) {
  if (!list.length) return { html: '<h3 style="margin:18px 0 6px">Things to check</h3><p>Nothing found. ✔</p>', text: 'Things to check: nothing found.' };
  return { html: '<h3 style="margin:18px 0 6px;color:#a33">Things to check (' + list.length + ')</h3><ul>' + list.slice(0, 60).map(x => '<li>' + esc(x.text) + '</li>').join('') + '</ul>', text: 'Things to check (' + list.length + '):\n' + list.slice(0, 60).map(x => '- ' + x.text).join('\n') };
}
