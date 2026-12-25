/* Ledger Desk: reconcile an account with its bank or card statement (Dec 25 2026). Pure rules, no page needed; all money in whole cents.
   Signs are the books' own (money in +, money out -; what a card or loan owes is negative). reconcile.js turns a card's "owed" around for people.
   A finished statement is S.recons = [{ id, acct, end, bal, begin, n, at, by }], and each line on it carries rec[account id] = [that id, its cents]. */
(function (root) {
  'use strict';
  const cents = v => Math.round((Number(v) || 0) * 100);
  const FROM_BANK = /^(qbo|pdf|csv|opening|qb)$/;   // came from the bank's own file (or QuickBooks history, or the starting balance)

  // Every line that moves this account, as the account sees it. A matched transfer keeps the other side hidden: its own date is used here.
  function lines(S, id) {
    const out = [], hidden = new Map();
    S.txns.forEach(t => { if (t.matchOf) hidden.set(t.matchOf, t); });
    S.txns.forEach(t => {
      if (t.ignored || (t.accountId !== id && t.categoryId !== id) || t.accountId === t.categoryId) return;
      const own = t.accountId === id, twin = !own && hidden.get(t.id), mine = twin && twin.accountId === id ? twin : null;
      const r = t.rec && t.rec[id];
      out.push({ id: t.id, date: mine ? mine.date : t.date, name: (mine && mine.payee) || t.payee, memo: t.memo || '', check: own ? t.checkNum || '' : '', cents: own ? cents(t.amount) : -cents(t.amount),
        bank: own ? FROM_BANK.test(t.source || 'qbo') : !!mine, rec: r ? r[0] : '', was: r ? r[1] : null });
    });
    (S.journals || []).forEach(j => {
      const c = j.lines.reduce((a, l) => a + (l.accountId === id ? l.cents : 0), 0); if (!c) return;
      const r = j.rec && j.rec[id];
      out.push({ id: j.id, journal: true, date: j.date, name: 'Journal: ' + j.memo, memo: '', check: '', cents: c, bank: false, rec: r ? r[0] : '', was: r ? r[1] : null });
    });
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.cents - b.cents);
  }
  const sum = list => list.reduce((a, l) => a + l.cents, 0);
  const past = (S, id) => (S.recons || []).filter(r => r.acct === id).sort((a, b) => a.end.localeCompare(b.end));
  const last = (S, id) => past(S, id).pop() || null;

  // Is what was reconciled still so? off = how far the reconciled lines moved from the last statement; changed = lines whose amount is not what it was
  function check(S, id, all) {
    const l = last(S, id); if (!l) return null;
    const done = (all || lines(S, id)).filter(x => x.rec);
    return { last: l, off: sum(done) - l.bal, changed: done.filter(x => x.was !== null && x.was !== x.cents) };
  }

  const monthBefore = end => { const [y, m, d] = end.split('-').map(Number), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (d >= last) return end.slice(0, 8) + '01';                      // the statement ends on the month's last day: it starts on the 1st
    const p = new Date(Date.UTC(y, m - 2, 1)), dl = new Date(Date.UTC(p.getUTCFullYear(), p.getUTCMonth() + 1, 0)).getUTCDate(), s = new Date(Date.UTC(p.getUTCFullYear(), p.getUTCMonth(), Math.min(d, dl) + 1));
    return s.toISOString().slice(0, 10); };

  // The work list for one statement. start = first day of the statement (after the last reconciled one, or about a month before the end).
  function sheet(S, id, end) {
    const all = lines(S, id), l = last(S, id), open = all.filter(x => !x.rec);
    const start = l ? new Date(Date.parse(l.end + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10) : monthBefore(end);
    const list = open.filter(x => x.date <= end), later = open.filter(x => x.date > end);
    return { all, begin: sum(all.filter(x => x.rec)), start, first: !l, older: list.filter(x => x.date < start), now: list.filter(x => x.date >= start), later: later.filter(x => (Date.parse(x.date) - Date.parse(end)) / 864e5 <= 10) };
  }
  const tickedAtFirst = x => x.bank;

  // What could make the difference. diff = statement - ticked lines.
  function hints(sheetNow, ticked, diff) {
    const out = [], on = [], off = []; if (!diff) return out;
    sheetNow.older.concat(sheetNow.now, sheetNow.later).forEach(x => (ticked.has(x.id) ? on : off).push(x));
    off.filter(x => x.cents === diff).slice(0, 3).forEach(x => out.push({ k: 'tick', x }));
    on.filter(x => x.cents === -diff).slice(0, 3).forEach(x => out.push({ k: 'untick', x }));
    if (diff % 2 === 0) on.filter(x => x.cents === -diff / 2).slice(0, 2).forEach(x => out.push({ k: 'sign', x }));
    const seen = new Map();
    on.forEach(x => { const k = x.date + '|' + x.cents + '|' + x.name.toLowerCase(); if (seen.has(k) && x.cents === -diff && !out.some(o => o.k === 'double')) out.push({ k: 'double', x }); seen.set(k, x); });
    if (!out.length && diff % 9 === 0 && Math.abs(diff) >= 9) out.push({ k: 'swap' });
    return out;
  }

  function finish(S, { id, end, bal, ticked, recId, by, at }) {
    const sh = sheet(S, id, end), on = sh.older.concat(sh.now, sh.later).filter(x => ticked.has(x.id));
    if (sh.begin + sum(on) !== bal) return null;
    const l = last(S, id); if (l && end <= l.end) return null;
    const byId = new Map(S.txns.map(t => [t.id, t]).concat((S.journals || []).map(j => [j.id, j])));
    on.forEach(x => { const t = byId.get(x.id); t.rec = Object.assign({}, t.rec, { [id]: [recId, x.cents] }); });
    const r = { id: recId, acct: id, end, bal, begin: sh.begin, n: on.length, in: sum(on.filter(x => x.cents > 0)), out: sum(on.filter(x => x.cents < 0)), at, by };
    S.recons = (S.recons || []).concat(r);
    return r;
  }
  // Only the newest statement of an account can be undone (the next one starts from it)
  function undo(S, recId) {
    const r = (S.recons || []).find(x => x.id === recId); if (!r || last(S, r.acct) !== r) return false;
    S.txns.concat(S.journals || []).forEach(t => { if (t.rec && t.rec[r.acct] && t.rec[r.acct][0] === recId) { delete t.rec[r.acct]; if (!Object.keys(t.rec).length) delete t.rec; } });
    S.recons = S.recons.filter(x => x !== r); if (!S.recons.length) delete S.recons;
    return true;
  }
  root.LedgerReconcileRules = { cents, lines, sheet, check, hints, finish, undo, last, past, sum, tickedAtFirst, monthBefore };
})(typeof window !== 'undefined' ? window : globalThis);
