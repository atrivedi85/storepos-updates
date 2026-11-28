// Hotel Desk: where the rules from Setup are applied. Plain functions that take the hotel's HotelCore (`core`) and its config (`c`).
// hotel-core.js calls these at the moment a rule matters (booking, check-in, posting, night audit, ...); the timer calls cronTick.
// Every function here does nothing different from before until the matching setting is changed (see the defaults in hotel-rules.js).
import * as RU from './hotel-rules.js';
import { addDays, isDate, usd, clip, now, err, localParts, addMin } from './hotel-rules.js';

const nightsBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const R = c => c.rules;
const EMAIL = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/;

/* ---------- the settings screens ---------- */
export function rulesView(core, c) {
  return { pages: RU.PAGES.map(p => ({ id: p.id, group: p.group, name: p.name, intro: p.intro, bytype: !!p.bytype, fields: p.fields })), meta: RU.META(), values: c.rules, types: c.types.map(t => ({ code: t.code, name: t.name })), taxes: c.taxes.map(t => ({ code: t.code, name: t.name })), guestTypes: RU.GUEST_TYPES, pins: RU.pinList(core), cats: RU.CATS, steps: RU.STEPS };
}

/* ---------- the monthly budget against what really happened ---------- */
export function budgetVsActual(core, c, month) {
  const m = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : c.bdate.slice(0, 7), from = m + '-01', last = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10), to = last < c.bdate ? last : c.bdate;
  const bud = (R(c).budget.months || []).find(x => x.month === m) || null;
  const col = to >= from ? core.stats2({ from, to }, c).cols.day : { roomRev: 0, occAvail: 0, adr: 0, revpar: 0 };
  const act = { roomRev: col.roomRev, occ: col.occAvail, adr: col.adr, revpar: col.revpar };
  const v = (a, b) => b ? { diff: a - b, pct: Math.round((a - b) / b * 1000) / 10 } : null;
  return { month: m, from, to, budget: bud, actual: act, variance: bud ? { roomRev: v(act.roomRev, bud.roomRev), occ: v(act.occ, bud.occ), adr: v(act.adr, bud.adr), revpar: v(act.revpar, bud.revpar) } : null };
}
