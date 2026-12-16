// Hotel Desk -> Back Office (trivedipos.com/office): money taken in per business day, numbers only. Read-only; nothing in Hotel Desk changes.
// Only our own Worker can ask (hotel.js kind 'money', asked by cloud/src/office.js inside the Ledger object). No guest names, rooms or card details leave the hotel.
// A payment is a negative folio line, a refund or cash paid out a positive one, so "money in" for a day = minus the sum of that day's payment-code lines.
const TYPES = ['CASH', 'CRED', 'AREC', 'GFTCRD'];
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

export function moneyByDay(core, from, to) {
  const c = core.kv('config', null); if (!c) return { ok: true, name: '', bdate: '', days: [] };
  if (!isDay(from) || !isDay(to) || to < from) return { ok: false, error: 'Check the dates.' };
  const code = new Map((c.codes || []).filter(k => TYPES.includes(k.type)).map(k => [k.code, k])), days = new Map();
  for (const r of core.rows('SELECT bdate, code, SUM(amount) t, COUNT(*) n FROM lines WHERE bdate>=? AND bdate<=? GROUP BY bdate, code', from, to)) {
    const k = code.get(r.code); if (!k || !r.t) continue;
    const d = days.get(r.bdate) || { day: r.bdate, cash: 0, check: 0, card: 0, other: 0, codes: {} }; days.set(r.bdate, d);
    const v = -r.t, slot = k.type === 'CRED' ? 'card' : k.type === 'CASH' ? (/che(ck|que)/i.test(k.name) ? 'check' : 'cash') : 'other';
    d[slot] += v; d.codes[k.name] = (d.codes[k.name] || 0) + v;
  }
  // Who took it in (owner, Dec 16 2026): the same money split by the staff member who posted it, for the Back Office's day drop-down. Names only.
  for (const r of core.rows('SELECT bdate, user, code, SUM(amount) t FROM lines WHERE bdate>=? AND bdate<=? GROUP BY bdate, user, code', from, to)) {
    const k = code.get(r.code), d = days.get(r.bdate); if (!k || !r.t || !d) continue;
    const slot = k.type === 'CRED' ? 'card' : k.type === 'CASH' ? (/che(ck|que)/i.test(k.name) ? 'check' : 'cash') : 'other', nm = String(r.user || '').slice(0, 60) || 'Unknown';
    d.who = d.who || []; let w = d.who.find(x => x.name === nm); if (!w) { w = { name: nm, cash: 0, check: 0, card: 0, other: 0 }; d.who.push(w); } w[slot] += -r.t;
  }
  for (const d of days.values()) (d.who || []).sort((a, b) => (b.cash + b.check + b.card) - (a.cash + a.check + a.card));
  return { ok: true, name: c.name || '', bdate: c.bdate || '', days: [...days.values()].sort((a, b) => a.day < b.day ? -1 : 1) };
}
