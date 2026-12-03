// Hotel Desk: Night Audit History (Dec 2026). The list of every night audit, and the folios of one night for printing later.
// The paperwork itself is the saved pack (hotel-reports.js: savePack / readPack, report 'auditpack'). The folios are NOT kept in the pack:
// they are worked out here from the stored folio lines up to that business date, so any night can be printed whenever the owner wants.
// Who may look: owner, manager and night auditor.
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const isDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
export const isOp = name => name === 'auditHistory' || name === 'auditFolios';
const MAX_FOLIOS = 600;

// Every night audit, newest night first.
export function history(core, a) {
  const lim = Math.max(1, Math.min(800, Math.round(Number(a && a.limit)) || 120)), packs = new Set(core.rows("SELECT bdate FROM auditpack WHERE bdate NOT LIKE '%#%'").map(x => x.bdate));
  const rows = core.rows('SELECT bdate, data FROM audits ORDER BY bdate DESC LIMIT ?', lim).map(x => {
    const d = JSON.parse(x.data), F = d.flags || {}, auto = !!F.auto || d.by === 'automatic audit';
    return { date: x.bdate, by: auto ? 'Automatic' : String(d.by || ''), auto, at: d.at || 0, sold: d.sold || 0, roomRev: d.roomRev || 0, pack: packs.has(x.bdate) };
  });
  return { rows };
}

// The folios of one night: every guest who was in house that night (the stay covers it) or checked out on that business date,
// each with the lines posted up to the end of that date, so the balance is what it was when the day closed.
export function foliosFor(core, c, date) {
  if (!isDate(date)) throw err(400, 'Pick a night.');
  if (!core.one('SELECT 1 x FROM audits WHERE bdate=?', date)) throw err(404, 'There is no night audit for that date.');
  const list = core.rows("SELECT data FROM res WHERE status IN ('inhouse','out') AND arrive<=? AND (depart>? OR (status='out' AND depart=?)) ORDER BY room, name LIMIT ?", date, date, date, MAX_FOLIOS + 1).map(x => JSON.parse(x.data));
  const folios = list.slice(0, MAX_FOLIOS).map(r => {
    const lines = core.rows('SELECT * FROM lines WHERE res=? AND bdate<=? ORDER BY id', r.id, date), { history, ...res } = r;
    return { res, lines, balance: lines.reduce((s, l) => s + l.amount, 0), why: r.status === 'out' && r.depart === date ? 'out' : 'in' };
  });
  return { date, folios, more: list.length > MAX_FOLIOS };
}

export function op(core, name, a, me, c) {
  if (!['owner', 'manager', 'night'].includes(me.role)) throw err(403, 'Only the owner, a manager or the night auditor can see the night audit history.');
  if (name === 'auditHistory') return { status: 200, json: { ok: true, ...history(core, a) } };
  return { status: 200, json: { ok: true, ...foliosFor(core, c, String((a && a.date) || '')) } };
}
