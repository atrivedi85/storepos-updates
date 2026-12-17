// Hotel Desk — Grocery Cash Drawer (owner, Dec 15 2026). A SEPARATE little cash log the front desk keeps for the hotel's grocery counter.
// It is kept completely apart from the hotel's own money: it NEVER touches folios, payments, the cashier shift, the night audit, or any hotel report or total.
// Staff log "cash collected at the end of my shift" here; it only feeds the Back Office's own Grocery tab (groceryByDay in office.js), shown there on its own and never merged with the hotel cash book.
// All amounts are whole cents. An entry is never deleted outright: "void" hides it but keeps who removed it.
function err(code, msg) { const e = new Error(msg); e.code = code; return e; }
const ok = x => ({ status: 200, json: { ok: true, ...(x || {}) } });
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const cents = v => { const n = Math.round(Number(String(v == null ? '' : v).replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) ? n : NaN; };
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const today = () => new Date().toISOString().slice(0, 10);

export function isOp(op) { return op === 'grocAdd' || op === 'grocList' || op === 'grocVoid'; }

const row = e => ({ id: e.id, day: e.bdate, cents: e.cents, who: e.who || '', note: e.note || '', by: e.by || '', at: e.at, typed: e.typed || null });
function dayList(core, day) { const entries = core.rows('SELECT * FROM grocery WHERE bdate=? AND void=0 ORDER BY id DESC', day).map(row); return { day, total: entries.reduce((s, e) => s + e.cents, 0), count: entries.length, entries }; }
function recent(core, day) { return core.rows('SELECT bdate day, SUM(cents) total, COUNT(*) count FROM grocery WHERE void=0 AND bdate<? GROUP BY bdate ORDER BY bdate DESC LIMIT 14', day); }

function state(core, me, day) {
  const t = dayList(core, day); const boss = me.role === 'owner' || me.role === 'manager' || !!me.master;
  t.entries.forEach(e => { e.mine = boss || e.by === me.username; });   // may this person remove it (×)
  return { today: t, recent: recent(core, day), bdate: day };
}

// Ops the front desk uses. Reached from hotel-core.js handle() after desk() (front desk + managers + owner; not housekeeping).
// The grocery day runs 7:00 AM to 7:00 AM by the hotel's clock (owner, Dec 16 2026): cash typed in before 7 AM counts for the day before,
// so the night person's 6 AM count goes with yesterday whether or not the night audit has run. Not tied to the hotel's business date any more.
export const CUTOFF_HOURS = 7;
export function grocDay(core, at) { const ms = (at != null ? at : (typeof core.clock === 'function' ? core.clock() : Date.now())) - CUTOFF_HOURS * 3600e3; return typeof core.localDay === 'function' ? core.localDay(ms) : new Date(ms).toISOString().slice(0, 10); }
// Back-dating (owner, Dec 17 2026): staff who forgot can pick the date and time the cash was collected, up to 14 days back.
// The entry goes under the grocery day of THAT time, and keeps when it was really typed (typed) so the Back Office shows "entered later".
export const BACK_DAYS = 14;

export function op(core, name, a, me, c) {
  const day = grocDay(core);
  if (name === 'grocList') return ok(state(core, me, day));
  if (name === 'grocAdd') {
    const amt = cents(a.amount); if (!(amt > 0) || amt > 1e8) throw err(400, 'Type how much cash was collected.');
    const who = clip(a.who, 60) || clip(me.name || me.username, 60), now = core.clock();
    let at = now;
    if (a.at != null && a.at !== '') {
      at = Math.round(Number(a.at)); if (!Number.isFinite(at)) throw err(400, 'Check the date and time.');
      if (at > now + 5 * 60e3) throw err(400, 'That date and time is in the future.');
      if (at < now - BACK_DAYS * 864e5) throw err(400, 'You can only go back ' + BACK_DAYS + ' days. Ask a manager to add it in the Back Office.');
    }
    const late = Math.abs(now - at) > 10 * 60e3, forDay = grocDay(core, at);
    core.sql.exec('INSERT INTO grocery(bdate,cents,who,note,by,at,typed) VALUES(?,?,?,?,?,?,?)', forDay, amt, who, clip(a.note, 120), me.username, at, late ? now : null);
    core.log(me.username, 'grocery cash collected $' + (amt / 100).toFixed(2) + (late ? ' (back-dated to ' + forDay + ')' : ''));
    return ok({ ...state(core, me, day), saved: { day: forDay, late } });
  }
  if (name === 'grocVoid') {
    const e = core.one('SELECT * FROM grocery WHERE id=?', Number(a.id) || 0); if (!e || e.void) throw err(404, 'That entry was not found.');
    const boss = me.role === 'owner' || me.role === 'manager' || !!me.master;
    if (!boss && e.by !== me.username) throw err(403, 'Only a manager or the person who logged it can remove it.');
    core.sql.exec('UPDATE grocery SET void=1, void_by=? WHERE id=?', me.username, e.id);
    core.log(me.username, 'grocery entry removed');
    return ok(state(core, me, day));
  }
  throw err(404, 'Unknown.');
}

// For the Back Office Grocery tab only (cloud/src/office.js asks via hotel.js kind 'grocery'). Numbers only; no hotel money is ever mixed in.
export function groceryByDay(core, from, to) {
  const c = core.kv('config', null); if (!c) return { ok: true, name: '', bdate: '', days: [], entries: [] };
  if (!isDay(from) || !isDay(to) || to < from) return { ok: false, error: 'Check the dates.' };
  const days = core.rows('SELECT bdate day, SUM(cents) cents, COUNT(*) count FROM grocery WHERE void=0 AND bdate>=? AND bdate<=? GROUP BY bdate ORDER BY bdate', from, to);
  const whoByDay = new Map();
  for (const r of core.rows('SELECT DISTINCT bdate, who FROM grocery WHERE void=0 AND bdate>=? AND bdate<=?', from, to)) { if (!r.who) continue; const a = whoByDay.get(r.bdate) || []; if (!a.includes(r.who)) a.push(r.who); whoByDay.set(r.bdate, a); }
  const entries = core.rows('SELECT * FROM grocery WHERE void=0 AND bdate>=? AND bdate<=? ORDER BY bdate DESC, at DESC, id DESC', from, to).map(e => ({ day: e.bdate, cents: e.cents, who: e.who || '', note: e.note || '', by: e.by || '', at: e.at, typed: e.typed || null }));
  return { ok: true, name: c.name || '', bdate: c.bdate || '', days: days.map(d => ({ day: d.day, cents: d.cents, count: d.count, who: whoByDay.get(d.day) || [] })), entries };
}
