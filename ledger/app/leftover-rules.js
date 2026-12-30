/* Ledger Desk: "is everything done?", "what still needs to be done". Reads the question (no AI) and counts what is left from the books.
   The AI never answers this one: it guessed, and once said "not everything is done" and "nothing remains" one after the other.
   No screen. Tested by ledger/test/leftover.test.mjs. */
(function (root) {
  'use strict';
  const MON = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const set = s => new Set(s.split(' '));
  const PLAIN = set('is are was were am be been has have had do does did what whats which any anything everything every thing things all else still yet now the a an my our your this that it its i we you me us they to in on of for at with by here there company companies business book books ledger desk bookkeeping accounting account accounts work job please ok okay so and or not nothing need needs needed should must can could will would got get getting already really just tell show list give know let up how far along more today transaction transactions thing item items stuff else about ai');
  const END = set('done finished finish complete completed incomplete unfinished left remaining remains remain missing pending outstanding caught status attention next todo date ready good set');
  const norm = q => String(q || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\bto-do\b/g, 'todo').replace(/'(s|re|ve|m)\b/g, ' ').replace(/n't\b/g, ' not').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  // -> null, or { month: '' | '2026-10' }
  function asked(q, company, today) {
    let s = norm(q); if (!s || s.length > 140) return null;
    const co = norm(company); if (co) { s = s.replace(co, ' '); const short = co.replace(/ (llc|inc|corp|co|ltd)$/, ''); if (short.length > 3) s = s.replace(short, ' '); }
    let month = ''; const [Y, M] = String(today).split('-').map(Number);
    s = s.replace(new RegExp('\\b(?:month of )?(' + MON.map(m => m + '|' + m.slice(0, 3)).join('|') + ')(?: (20\\d\\d))?\\b'), (all, m, y) => {
      if (m === 'may' && !/\b(in|for|of|is|month of) may\b/.test(s)) return all;
      const i = MON.findIndex(x => x.slice(0, 3) === m.slice(0, 3)) + 1; month = (y || (i > M ? Y - 1 : Y)) + '-' + String(i).padStart(2, '0'); return ' ';
    });
    const w = s.split(' ').filter(Boolean); if (!w.length || !w.every(x => PLAIN.has(x) || END.has(x))) return null;
    const t = ' ' + w.join(' ') + ' ', has = x => w.includes(x);
    const need = /\b(need|needs|needed|have|has|got|should|must|left|still|else)\b/.test(t);
    const end = w.some(x => END.has(x) && !['date', 'good', 'ready', 'set', 'next'].includes(x)) || / up to date /.test(t) || / how far /.test(t) || / (all|everything|books|we|it) (is |are )?(good|ready|set) /.test(t)
      || (/ what .*next /.test(t) && w.length <= 7) || (has('do') && need && has('what') && /\bdo( next| now| here| still| yet)? $| to do /.test(t))
      || (need && / do (anything|something) else /.test(t));
    if (!end) return null;
    const first = w[0], opens = ['is', 'are', 'was', 'were', 'am', 'what', 'whats', 'which', 'any', 'anything', 'everything', 'did', 'do', 'does', 'have', 'has', 'how', 'all', 'status', 'so', 'ok', 'okay', 'and', 'tell', 'show', 'list', 'give', 'please', 'can', 'could', 'still', 'ai', 'need'].includes(first);
    return opens || (month && w.length <= 3) ? { month } : null;
  }

  /* What is left, from numbers the screen counted. n = { checks, cardpays, other, deposits, depositTotal, depFrom, depTo, depPart, stale: [{ name, last }], unsplit: [{ name, n, total }], dups }
     -> [{ k, now, title, note }], what to do now first, then what can wait. fmt = { money, date } */
  function build(n, fmt) {
    const out = [], pl = (x, w) => x.toLocaleString('en-US') + ' ' + w + (x === 1 ? '' : 's'), add = (k, title, note, later) => out.push({ k, now: !later, title, note: note || '' });
    if (n.other) add('other', pl(n.other, 'transaction') + ' without a category');
    if (n.cardpays) add('cardpays', pl(n.cardpays, 'credit card payment') + ' to match', 'I need to know which card or which bank account.');
    if (n.checks) add('checks', pl(n.checks, 'check') + ' without a category', 'Tell me what each one was for.');
    n.stale.forEach(a => add('stale', 'Newer statements for ' + a.name, 'The last transaction is from ' + fmt.date(a.last) + '.'));
    if (n.deposits) add('deposits', fmt.money(n.depositTotal) + ' of bank deposits not recorded as income', (n.depPart ? 'Part of what ' : '') + pl(n.deposits, 'deposit') + ', ' + fmt.date(n.depFrom) + (n.depTo !== n.depFrom ? ' – ' + fmt.date(n.depTo) : '') + (n.depPart ? ', brought in' : '') + '. Until then your profit looks too low.');
    if (n.dups) add('dups', pl(n.dups, 'possible double charge') + ' to look at');
    n.unsplit.forEach(a => add('unsplit', 'Interest to split on ' + pl(a.n, 'loan payment') + ' (' + fmt.money(a.total) + ')', 'This can wait for the lender’s yearly interest letter in January.', true));
    return out;
  }
  root.LedgerLeftover = { asked, build };
})(typeof window !== 'undefined' ? window : globalThis);
