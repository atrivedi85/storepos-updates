// Back Office for a Store POS store (owner, Dec 26 2026): the same cash book as for a hotel, but money IN is read from the store's daily
// totals (pos_daily, sent by the store PC every 15 minutes: numbers only, source/app/main.js dayTotals). Nothing here changes Store POS.
//   cash  = cash kept in the drawer that day (cash taken, less change given and cash refunds)   -> `cashIn`; registers older than 1.30.1 only
//           send cash before change (`pay.Cash`), so those days are marked `rough`
//   regout = cash paid out AT the register (Cash Payout / Pay Out there). It already left the drawer, so it comes off cash on hand by itself.
//   sales = what was sold that day, tax in, less refunds ("how much business").
// Privacy: the site owner can only link a store he is an owner or manager of, and it is read only while he still is: when the store's owner
// takes him off the store, the place stops showing that store's numbers.
const cents = v => Math.round((Number(v) || 0) * 100);
const CARD = /credit|debit|visa|master|amex|discover|\bebt\b|card/i, NOT_CARD = /gift/i;

/** Stores this person may link: owner or manager, and let in by the store (not waiting for approval), the same rule as the phone app's numbers. */
export function storesFor(L, user) {
  return L.rows("SELECT s.id, s.name FROM stores s JOIN store_members m ON m.store_id=s.id WHERE m.user=? AND m.role IN ('owner','manager') AND m.wrapped IS NOT NULL ORDER BY s.name", user).map(s => ({ id: s.id, name: s.name }));
}
const stillMine = (L, store, user) => !!L.one("SELECT 1 x FROM store_members WHERE store_id=? AND user=? AND role IN ('owner','manager') AND wrapped IS NOT NULL", store, user);

/** { days:[{day,cash,check,card,other,sales,count,regout,rough,codes}], name, seen } in whole cents, or { error, days:[] }. */
export function storeMoney(L, store, by, from, to) {
  const st = L.one('SELECT name, seen FROM stores WHERE id=?', store);
  if (!st) return { error: 'This store is no longer linked to a Trivedi account.', days: [] };
  if (!stillMine(L, store, by)) return { error: 'This store no longer shares its numbers with you. Its owner can add you again in Store POS, Settings, Members.', days: [] };
  const days = [];
  for (const r of L.rows('SELECT data FROM pos_daily WHERE store_id=? AND day>=? AND day<=? ORDER BY day', store, from, to)) {
    let d; try { d = JSON.parse(r.data); } catch (e) { continue; }
    const pay = d.pay || {}, codes = {}; let check = 0, card = 0, other = 0;
    for (const [k, v] of Object.entries(pay)) { const c = cents(v); if (!c) continue; codes[k] = c; if (k === 'Cash') continue; if (/^check$/i.test(k)) check += c; else if (CARD.test(k) && !NOT_CARD.test(k)) card += c; else other += c; }
    days.push({ day: d.day, cash: d.cashIn == null ? cents(pay.Cash) : cents(d.cashIn), rough: d.cashIn == null && !!cents(pay.Cash), check, card, other, sales: cents(d.amount) - cents(d.refundAmt), count: Number(d.sales) || 0, regout: cents(d.payout), codes });
  }
  return { days, name: st.name, seen: st.seen || 0 };
}
