/* Ledger Desk: which check picture goes with which check in the books. No screen, no AI. Tested by ledger/test/checkpics.test.mjs.
   reads: what was read from a statement or a photo { n, amount, date (ISO or ''), yg (the year was guessed), acct ('' = not known) }
   lines: money paid out of a bank account { id, n, amount (no sign), date, acct, check (the line is a check) }
   One picture goes to one line at most, and one line gets one picture at most. When two lines fit equally well, neither is taken. */
(function (root) {
  'use strict';
  const num = n => (n && Number(n) ? String(Number(n)) : '');
  const same = (a, b) => !!a && !!b && Math.abs(a - b) < 0.005;
  const day = d => Date.parse(d + 'T00:00:00Z') / 864e5;
  function gap(r, l) {
    if (!r.date || !l.date) return 1e6;
    if (!r.yg) return Math.abs(day(r.date) - day(l.date));
    const y = +l.date.slice(0, 4);   // only month and day were printed: the nearest year counts
    return Math.min(...[y - 1, y, y + 1].map(v => Math.abs(day(v + r.date.slice(4)) - day(l.date))));
  }
  const inAcct = (r, list) => { const own = r.acct ? list.filter(l => l.acct === r.acct) : []; return own.length ? own : list; };
  function match(reads, lines) {
    const hits = [], missing = [], unsure = [], extra = [], used = new Set(), done = new Set();
    const hit = (r, l, how, warn) => { used.add(l.id); done.add(r); hits.push({ read: r, line: l, how, warn: warn || '' }); };
    // 1. check number and amount
    const groups = new Map();
    reads.forEach(r => { const n = num(r.n); if (!n || !r.amount) return; const k = n + '|' + Math.round(r.amount * 100) + '|' + (r.acct || ''); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
    groups.forEach(group => {
      const r0 = group[0], all = inAcct(r0, lines.filter(l => num(l.n) === num(r0.n) && same(l.amount, r0.amount)));
      if (!all.length) return;
      const pairs = [];
      group.forEach(r => all.forEach(l => pairs.push({ r, l, d: gap(r, l) })));
      pairs.sort((a, b) => a.d - b.d);
      pairs.forEach(p => {
        if (done.has(p.r) || used.has(p.l.id)) return;
        const free = all.filter(l => !used.has(l.id)), ties = free.filter(l => gap(p.r, l) === p.d), waiting = group.filter(r => !done.has(r));
        if (free.length > 1 && (ties.length > 1 && waiting.length < ties.length || p.d > 45 && waiting.length < free.length)) { done.add(p.r); unsure.push(p.r); return; }
        hit(p.r, p.l, 'number and amount');
      });
      group.forEach(r => { if (!done.has(r)) { done.add(r); extra.push(r); } });   // the same picture twice
    });
    // 2. the check number alone, with a warning about the amount
    reads.forEach(r => {
      const n = num(r.n); if (done.has(r) || !n) return;
      const cands = inAcct(r, lines.filter(l => num(l.n) === n && !used.has(l.id))).map(l => ({ l, d: gap(r, l) })).filter(x => !r.date || x.d <= 200).sort((a, b) => a.d - b.d);
      if (!cands.length) return;
      if (cands.length > 1 && cands[0].d === cands[1].d) { done.add(r); unsure.push(r); return; }
      hit(r, cands[0].l, 'number', r.amount && !same(r.amount, cands[0].l.amount) ? 'amount' : '');
    });
    // 3. the only check of that amount around that date (when one side has no number)
    reads.forEach(r => {
      if (done.has(r) || !r.amount) return;
      const cands = inAcct(r, lines.filter(l => l.check && !used.has(l.id) && same(l.amount, r.amount) && (!num(l.n) || !num(r.n)) && (!r.date || gap(r, l) <= 60)));
      if (cands.length === 1) hit(r, cands[0], 'amount');
    });
    reads.forEach(r => { if (!done.has(r)) missing.push(r); });
    return { hits, missing, unsure, extra };
  }
  const api = { match, num };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.LedgerCheckPicRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
