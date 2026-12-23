/* Ledger Desk AI chat: questions about money that the books can answer exactly ("how much did we pay Duke Energy this year",
   "when did we last pay Spectrum", "what do I owe on Amex", "any double charges"). Reads the words and counts from the books.
   No AI, no screen. The numbers are made the same way Reports and the account balances make them (core.js: debits and natural).
   A name that fits nothing, or more than one thing, is said so and asked about; never guessed.
   askbooks.js draws the answers. Tested by ledger/test/askbooks.test.mjs. */
(function (root) {
  'use strict';
  const R = () => root.LedgerChatRules, C = () => root.LedgerCore;
  const money = n => (n < -0.004 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usDate = s => s.slice(5, 7) + '/' + s.slice(8, 10) + '/' + s.slice(0, 4);
  const plural = (n, w) => n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
  const sum = list => Math.round(list.reduce((s, v) => s + v * 100, 0)) / 100;

  // ---------------- reading the question ----------------
  const WE = '(?:we|i|you|they)', PAY = '(?:pay|paid|spend|spent|give|gave|send|sent)';
  /* -> { kind, name, from, to, label } or null. Only sentences whose whole shape is known are taken. */
  function parse(q, vocab, today) {
    const raw = String(q || '').trim(); if (!raw || raw.length > 140 || !R()) return null;
    let t = R().clean(raw, vocab).replace(/\bisnt\b/g, 'is not').replace(/\barent\b/g, 'are not').replace(/\bwasnt\b/g, 'was not');
    for (let i = 0; i < 3; i++) t = t.replace(/^(?:please|ok|okay|so|and|hey|now|can you tell me|could you tell me|tell me|can you|could you) (?=.)/, '').replace(/ (?:please|thanks|thank you)$/, '');
    const is = (kind, more) => Object.assign({ kind, name: '', from: '', to: '', label: '' }, more);
    let m;
    if (/^(?:(?:would|will) you )?(?:undo\b.*|go back|(?:put|take|change) (?:it|that|them|those) back|revert(?: it| that)?|reverse (?:it|that))$/.test(t)) return is('undo');
    if ((m = /^all (?:of )?(?:the |my |our )?(.+?) (?:is|are|should be|go(?:es)? (?:to|under|in)) (?:under |in )?(.+)$/.exec(t))) return is('move', { name: m[1], cat: m[2] });
    if ((m = /^why (.+)$/.exec(t))) return is('why', { rest: m[1] });
    if ((m = /^(.+?) (?:is|was|are) not (?:a |an |under |in )?(.+)$/.exec(t))) return is('not', { name: m[1], cat: m[2] });

    // the dates
    t = t.replace(/\b(?:right now|currently|so far|as of now|as of today|now|all time|ever|in all|all together|altogether)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const Y = today.slice(0, 4);
    let from = '', to = '', label = '';
    if (/\b(?:ytd|year to date)\b/.test(t)) { from = Y + '-01-01'; to = today; label = 'this year'; t = t.replace(/\b(?:for )?(?:the )?(?:ytd|year to date)\b/, ' '); }
    else { const d = R().takeDates(t, today); t = d.t; from = d.from; to = d.to; label = d.dateLabel; }
    t = t.replace(/\s+/g, ' ').trim();
    if (from || to) t = t.replace(/(?: (?:in|for|during|of|from|on))+$/, '');   // left over from "for last month"
    const on = (kind, more) => is(kind, Object.assign({ from, to, label }, more));

    if (/^(?:(?:are|is) there |do (?:we|i) have |did (?:we|i) get |check for |look for |find )?(?:any )?(?:possible )?(?:double (?:charges?|payments?|billing)|charged twice)$/.test(t) || /^any duplicates?(?: charges?| payments?)?$/.test(t)) return on('dups');
    if ((m = /^did (?:(?:we|i) get |(.+?) )?(?:charged?|charge (?:us|me)|billed?|bill (?:us|me)) (?:us |me )?twice$/.exec(t))) return on('dups', { name: m[1] || '' });
    if ((m = /^what (?:was|is|were) (?:the |that |this )?\$? ?(\d[\d,]*(?:\.\d\d)?)(?: dollars?)?(?: (?:charge|payment|check|one|deposit|transaction|purchase))? for$/.exec(t))) return on('whatfor', { amount: +m[1].replace(/,/g, '') });
    if (/^(?:which|what) (?:bank|account|bank account)\b.*\b(?:paid|pay|paying)\b/.test(t)) {
      const name = t.replace(/\b(?:which|what|bank|account|did|do|does|is|was|we|i|you|paid|pay|paying|from|with|used|to|the|my|our)\b/g, ' ').replace(/\s+/g, ' ').trim();
      return name ? on('whichbank', { name }) : null;
    }

    // what is owed, what is in the bank
    if (/^(?:what(?:s| is)|how much(?: money| cash)?)(?: (?:is|do (?:we|i) have|have (?:we|i) got))? (?:in|at) (?:the |my |our )?(?:bank|banks|bank accounts?)$/.test(t) ||
      /^how much (?:money|cash) do (?:we|i) have(?: in the bank)?$/.test(t) || /^(?:(?:what(?:s| is)) )?(?:(?:the|my|our) )?bank balances?$/.test(t)) return on('bank');
    if ((m = /^(?:how much|what) (?:(?:do|does|did) )?(?:we |i )?(?:still )?owed?(?: (?:on|to) (.+))?$/.exec(t)) || (m = /^(?:how much|whats|what is) (?:is )?owed(?: (?:on|to) (.+))?$/.exec(t))) return on('owe', { name: m[1] || '' });
    if ((m = /^(?:(?:whats|what is|show me|show) )?(?:(?:the|my|our) )?balance (?:of|on|in) (.+)$/.exec(t)) || (m = /^(?:whats|what is) (?:(?:the|my|our) )?(.+?) balance$/.exec(t)) || (m = /^(.+?) balance$/.exec(t))) return on('balance', { name: m[1] });
    if ((m = /^(?:how much|whats|what is) (?:is )?(?:in|on) (.+)$/.exec(t))) return on('balance', { name: m[1], soft: true });

    // the whole business: income, expenses, profit, deposits
    const my = '(?:(?:my|our|the) )?';
    if (new RegExp('^(?:(?:whats|what is|what was|how much(?: is| was)?) )?' + my + '(?:net )?(?:profit|net income)(?: (?:did|have) ' + WE + ' (?:make|made))?$').test(t) ||
      new RegExp('^how much (?:net )?profit (?:did |have )?' + WE + ' (?:make|made)$').test(t) || /^(?:did|are|have) (?:we|i) (?:making? |made |losing |lose |lost )(?:a )?(?:money|profit|loss)$/.test(t)) return on('profit');
    if (new RegExp('^how much(?: money)? (?:(?:did|have) )?' + WE + ' (?:make|made|earn|earned)$').test(t)) return on('made');
    if (new RegExp('^(?:(?:whats|what is|what was|what are|what were|how much(?: is| was| are| were)?) )?' + my + '(?:total )?(?:income|sales|revenue)(?: total)?(?: (?:did|have) ' + WE + ' (?:make|made|get|got|have|had|receive|received))?$').test(t)) return on('income');
    if (new RegExp('^(?:(?:whats|what is|what was|what are|what were|how much(?: is| was| are| were)?) )?' + my + '(?:total )?expenses(?: total)?$').test(t) ||
      new RegExp('^how much(?: money)? (?:(?:did|have|do) )?' + WE + ' (?:spend|spent)(?: in total)?$').test(t)) return on('expenses');
    if (/^(?:how much (?:(?:money )?(?:did|have) (?:we|i) )?deposit(?:s|ed)?|(?:total )?deposits(?: total)?|total deposited)$/.test(t)) return on('deposits');

    // one name: a payee, a category or a card
    const the = '(?:(?:the|my|our) )?';
    const named = (kind, re, more) => { const x = new RegExp(re).exec(t); return x ? on(kind, Object.assign({ name: x[1] }, more)) : null; };
    // "spend on flour" asks about a thing, not a name in the books: when nothing is called that, the AI may know who sells it
    const thing = /\b(?:spend|spent) (?:out )?(?:on|for) /.test(t);
    return named('count', '^how many (?:times|payments) (?:(?:did|have) )?' + WE + ' (?:pay|paid|made to) (.+)$') ||
      named('count', '^how many (?:times|payments) (?:to|at) (.+)$') ||
      named('last', '^when (?:(?:did|have) )?' + WE + ' (?:last )?(?:pay|paid) (.+?)(?: last)?$') ||
      named('last', '^when was (.+?) (?:last )?paid(?: last)?$') ||
      named('last', '^when was ' + the + 'last (?:payment to|time ' + WE + ' paid) (.+)$') ||
      named('last', '^(?:(?:whats|what is|what was) )?' + the + '(?:last|latest) payment to (.+)$') ||
      named('did', '^did (.+?) (?:get|got) paid$') || named('did', '^(?:has|was) (.+?) (?:been )?paid$') ||
      named('did', '^(?:did|have) ' + WE + ' (?:pay|paid) (.+)$') ||
      named('got', '^how much(?: money)? (?:(?:did|have) )?' + WE + ' (?:get|got|receive|received|collect|collected|make|made) from (.+)$') ||
      named('paid', '^how much(?: money)? (?:(?:did|have|do|does) )?' + WE + ' ' + PAY + '(?: out)?(?: (?:to|on|for|at|with|in))? (.+)$', thing ? { soft: true, thing: true } : null) ||
      named('paid', '^how much (?:in )?(.+?) (?:(?:did|have|do) )?' + WE + ' ' + PAY + '$') ||
      named('paid', '^what did ' + WE + ' (?:buy|get|purchase) (?:from|at) (.+)$') ||
      named('paid', '^add up (?:all )?(?:of )?' + the + '(.+)$') ||
      named('paid', '^total (?:paid|spent) (?:to|on|for|at) (.+)$') ||
      named('paid', '^(.+?) how much$', { soft: true }) ||
      named('paid', '^how much (?:(?:is|was|are|were) )?' + the + '(.+?)(?: bills?)?$', { soft: true });
  }

  // ---------------- which thing a name is ----------------
  const DROP = new Set('the my our a all of bill bills company'.split(' '));
  const POINTING = /^(?:that|those|this|these|them|they|it|him|her|one|ones|each|same|much|many|money)$/;
  const stem = w => w.replace(/ies$/, 'y').replace(/^taxes$/, 'tax').replace(/([^s])s$/, '$1');
  const words = s => R().tokens(s).filter(w => w !== '&' && w !== 'and').map(stem);
  const hasWords = (have, want) => want.every(w => have.includes(w)) || (want.join('').length >= 5 && have.some((h, i) => h === want.join('') || h + (have[i + 1] || '') === want.join('')));
  const isReg = a => (a.type === 'asset' || a.type === 'liability') && !a.sys && !a.archived;
  const isCard = a => isReg(a) && a.type === 'liability' && a.detail === 'credit';
  const isCat = a => !a.archived && !a.sys && (a.type === 'income' || a.type === 'expense' || a.type === 'equity');
  const payeeKey = t => C().normPayee(t.payee) || String(t.payee || '').toLowerCase();
  const real = books => books.txns.filter(t => !t.ignored && !t.matchOf && t.source !== 'opening');

  // register accounts a name fits: all its words (without "card" / "account" when others are left), or the last 4 digits
  function regsFor(books, name, type) {
    const all = words(name); if (!all.length) return [];
    const core = all.filter(w => !['card', 'credit', 'account', 'bank', 'loan'].includes(w));
    const list = books.accounts.filter(a => isReg(a) && (!type || type(a)));
    const exact = list.filter(a => hasWords(words(a.name), all));
    if (exact.length || !core.length) return exact;
    return list.filter(a => hasWords(words(a.name), core));
  }
  /* -> null (not a name: leave it to the AI), { none }, { pick: {type, ids|key, label} } or { many: [picks] }
     what = 'paid' (payments out: categories, cards, loans, payees) or 'got' (money in) */
  function resolve(books, name, what, thing) {
    const want = words(name).filter(w => !DROP.has(w));
    if (!want.length || want.length > 4 || want.some(w => POINTING.test(w)) || want.includes('check') || want.every(w => /^\d+$/.test(w))) return null;
    const cats = books.accounts.filter(a => isCat(a) && (what === 'got' ? a.type === 'income' : a.type !== 'income'));
    const catPick = list => ({ type: 'cat', ids: list.map(a => a.id), label: list[0].name.split(':')[0].trim() });
    const key = want.join(' ');
    // a category by its whole name, or the parent of sub-accounts (its total on the Profit & Loss)
    const under = cats.filter(a => a.name.split(':').some((part, i) => words(a.name.split(':').slice(0, i + 1).join(' ')).join(' ') === key));
    if (under.length) return { pick: under.length === 1 ? { type: 'cat', ids: [under[0].id], label: under[0].name } : catPick(under) };
    if (what !== 'got') {
      const regs = regsFor(books, want.join(' '), a => a.type === 'liability');
      const picks = regs.map(a => ({ type: 'acct', id: a.id, label: a.name }));
      if (picks.length === 1) return { pick: picks[0] };
      if (picks.length > 1) return { many: picks };
    }
    const part = cats.filter(a => hasWords(words(a.name), want));
    const groups = new Map();
    real(books).forEach(t => {
      if (what === 'got' ? t.amount <= 0 : t.amount >= 0) return;
      if (!hasWords(words(t.payee + ' ' + (t.memo || '') + ' ' + (t.origPayee || '')), want)) return;
      const k = payeeKey(t); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t);
    });
    const byName = k => ({ type: 'payee', keys: [k], words: want, label: groups.get(k)[0].payee });
    const outside = Array.from(groups.values()).flat().filter(t => !part.some(a => a.id === t.categoryId));
    if (part.length === 1 && !outside.length) return { pick: { type: 'cat', ids: [part[0].id], label: part[0].name } };
    if (part.length) {
      const picks = part.map(a => ({ type: 'cat', ids: [a.id], label: a.name })).concat(Array.from(groups.keys()).filter(k => groups.get(k).some(t => !part.some(a => a.id === t.categoryId))).slice(0, 4).map(byName));
      return picks.length === 1 ? { pick: picks[0] } : { many: picks };
    }
    if (!groups.size) return { none: true };
    const keys = Array.from(groups.keys());
    // one business written several ways ("WALMART #5521", "WALMART SUPERCENTER"): every one starts with the name
    const together = () => ({ type: 'payee', keys, words: want, label: keys.length === 1 ? groups.get(keys[0])[0].payee : name.toUpperCase() });
    const starts = keys.every(k => words(k).join('').startsWith(want.join('')));
    // a thing that is only one word inside one payee's name ("flour" in SAMPLE FLOUR CO) may be bought from others too
    if (thing && keys.length === 1 && !starts) return { none: true };
    if (keys.length === 1 || starts) return { pick: together() };
    return { many: keys.slice(0, 6).map(byName).concat({ type: 'payee', keys, words: want, label: 'All of them' }) };
  }

  // ---------------- counting ----------------
  const rows = books => books.txns.filter(t => !t.ignored).concat(books.journals || []);
  const within = (t, x) => (!x.from || t.date >= x.from) && (!x.to || t.date <= x.to);
  const totals = (books, x) => C().debits(rows(books), { from: x.from, to: x.to });
  const newest = list => list.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.seq || 0) - (a.seq || 0));
  const accOf = (books, id) => books.accounts.find(a => a.id === id) || {};
  // " in November 2026 (11/01/2026 – 11/30/2026)", or the first and last line counted
  function when(x, lines) {
    if (x.from || x.to) return ' ' + (/^(?:on|in|since|after|before|from|this|last|today|yesterday)\b/.test(x.label) ? '' : 'in ') + (x.label || 'those dates') + ' (' + (x.from ? usDate(x.from) : 'the start') + (x.to === x.from ? '' : ' – ' + (x.to ? usDate(x.to) : 'today')) + ')';
    const d = (lines || []).map(t => t.date).sort();
    return !d.length ? '' : d.length === 1 ? ' (' + usDate(d[0]) + ')' : ', ' + usDate(d[0]) + ' – ' + usDate(d[d.length - 1]);
  }
  // deposits not yet recorded as income make income and profit too low
  function depositNote(books, x) {
    const dep = books.accounts.find(a => a.sys === 'deposits'); if (!dep) return '';
    // after income was recorded from deposits (yearincome.js): without the ones that are not income
    const open = books.waiting && books.waiting();
    const bal = open ? open.total : C().natural(dep, C().debits(rows(books))[dep.id]);
    if (bal < 1 || !books.txns.some(t => !t.ignored && t.categoryId === dep.id && t.amount > 0 && within(t, x))) return '';
    return money(bal) + ' of bank deposits (all dates) is not recorded as income yet, so income and profit can be too low.';
  }
  // the income and expense accounts with their totals for the dates, as on the Profit & Loss
  function pl(books, x) {
    const d = totals(books, x), line = type => books.accounts.filter(a => a.type === type).map(a => ({ name: a.name, id: a.id, v: C().natural(a, d[a.id]) })).filter(l => Math.abs(l.v) >= 0.005).sort((a, b) => b.v - a.v);
    const inc = line('income'), exp = line('expense'), ti = sum(inc.map(l => l.v)), te = sum(exp.map(l => l.v));
    return { inc, exp, ti, te, net: sum([ti, -te]) };
  }
  const linesUnder = (books, ids, x) => newest(real(books).filter(t => ids.includes(t.categoryId) && within(t, x)));
  // payments to a card or loan: from the bank side, or on the card's own statement when the bank side isn't matched
  function paymentsTo(books, a, x) {
    return newest(real(books).filter(t => within(t, x) && ((t.categoryId === a.id && t.amount < 0) || (t.accountId === a.id && t.amount > 0 && !t.transferWith && books.isCardPay(t)))));
  }
  function paidLines(books, pick, x, sign) {
    if (pick.type === 'cat') return linesUnder(books, pick.ids, x);
    if (pick.type === 'acct') return paymentsTo(books, accOf(books, pick.id), x);
    return newest(real(books).filter(t => within(t, x) && (sign > 0 ? t.amount > 0 : t.amount < 0) && pick.keys.includes(payeeKey(t)) &&
      hasWords(words(t.payee + ' ' + (t.memo || '') + ' ' + (t.origPayee || '')), pick.words)));
  }
  // lines with no category that name this card or payee are not in a category's or card's total
  function unsorted(books, label, x) {
    const want = words(label).filter(w => !DROP.has(w) && !['card', 'credit', 'account'].includes(w) && !/^\d+$/.test(w));
    const list = want.length ? real(books).filter(t => t.amount < 0 && within(t, x) && books.isUncat(t) && words(t.payee + ' ' + (t.memo || '')).includes(want[0])) : [];
    return list.length ? plural(list.length, 'line') + ' that say' + (list.length === 1 ? 's ' : ' ') + want[0].toUpperCase() + ' (' + money(sum(list.map(t => -t.amount))) + ') ' + (list.length === 1 ? 'has' : 'have') + ' no category yet and ' + (list.length === 1 ? 'is' : 'are') + ' not counted.' : '';
  }
  const through = books => books.txns.filter(t => !t.ignored && t.source !== 'opening').reduce((m, t) => (t.date > m ? t.date : m), '');
  const ids = list => list.map(t => t.id);

  function named(books, u, pick) {
    const sign = u.kind === 'got' ? 1 : -1, list = paidLines(books, pick, u, sign), name = pick.label;
    const to = pick.type === 'acct' ? 'to ' + name : name;
    const notCounted = pick.type === 'payee' ? '' : unsorted(books, name, u);
    const each = t => Math.abs(t.amount);
    if (u.kind === 'paid' || u.kind === 'got') {
      if (pick.type === 'cat') {
        const d = totals(books, u), total = sum(pick.ids.map(id => C().natural(accOf(books, id), d[id])));
        const journal = (books.journals || []).some(j => within(j, u) && j.lines.some(l => pick.ids.includes(l.accountId)));
        if (!list.length && !journal) return { say: 'There is nothing under ' + name + when(u) + '.' };
        return { say: name + ' came to ' + money(total) + when(u, list) + ': ' + plural(list.length, 'transaction') + (journal ? ' and journal entries' : '') + '.', ids: ids(list), note: notCounted, total };
      }
      if (!list.length) return { say: (u.kind === 'got' ? 'I found nothing received from ' + name : 'I found no payment ' + (pick.type === 'acct' ? to : 'to ' + name)) + when(u) + '.', note: notCounted };
      const total = sum(list.map(each));
      const say = u.kind === 'got' ? 'You received ' + money(total) + ' from ' + name : 'You paid ' + money(total) + ' ' + (pick.type === 'acct' ? to : 'to ' + name);
      return { say: say + when(u, list) + ': ' + plural(list.length, 'transaction') + '.', ids: ids(list), note: notCounted, total };
    }
    const pay = t => 'The last payment ' + (pick.type === 'cat' ? 'under ' + name : 'to ' + name) + ' was ' + money(each(t)) + ' on ' + usDate(t.date) + ' from ' + (accOf(books, t.accountId).name || 'an account') + '.';
    const out = list.filter(t => t.amount < 0 || pick.type === 'acct');
    const all = paidLines(books, pick, {}, sign).filter(t => t.amount < 0 || pick.type === 'acct');
    const what = pick.type === 'cat' ? 'under ' + name : 'to ' + name;
    const none = () => ({ say: 'I found no payment ' + what + ' in the books' + when(u) + '.' + (all.length ? ' ' + pay(all[0]) : ''), ids: all.length ? [all[0].id] : [], note: [notCounted, through(books) ? 'The books go through ' + usDate(through(books)) + '; a payment after a statement ends is not in them yet.' : ''].filter(Boolean).join(' ') });
    if (!out.length) return none();
    if (u.kind === 'count') return { say: 'You paid ' + (pick.type === 'cat' ? 'under ' + name : name) + ' ' + plural(out.length, 'time') + when(u, out) + ', ' + money(sum(out.map(each))) + ' in all.', ids: ids(out), note: notCounted, total: sum(out.map(each)) };
    if (u.kind === 'did') return { say: 'Yes. ' + pay(out[0]) + (out.length > 1 ? ' There ' + 'are ' + out.length + ' such payments' + when(u, out) + '.' : ''), ids: ids(out), note: notCounted };
    return { say: pay(out[0]), ids: ids(out), note: notCounted };
  }

  function balances(books, u, today, list, owe) {
    const d = C().debits(rows(books), { to: today });
    const vals = list.map(a => ({ a, v: C().natural(a, d[a.id]) }));
    const lines = newest(books.txns.filter(t => !t.ignored && !t.matchOf && list.some(a => t.accountId === a.id || t.categoryId === a.id)));
    const last = a => books.txns.filter(t => !t.ignored && t.source !== 'opening' && (t.accountId === a.id || t.categoryId === a.id)).reduce((m, t) => (t.date > m ? t.date : m), '');
    const asOf = ' as of ' + usDate(today) + ' by the books';
    if (list.length === 1) {
      const { a, v } = vals[0], l = last(a);
      const say = a.type === 'liability' ? (v < -0.004 ? a.name + ' has a credit of ' + money(-v) : 'You owe ' + money(v) + ' on ' + a.name) : a.name + ' has ' + money(v);
      return { say: say + asOf + '.', ids: ids(lines), note: l ? 'The newest line there is ' + usDate(l) + '.' : 'No statement lines there yet.', total: v };
    }
    const total = sum(vals.map(x => x.v));
    return { say: (owe ? 'You owe ' + money(total) + ' on ' + plural(list.length, 'card') : 'You have ' + money(total) + ' in ' + plural(list.length, 'bank account')) + asOf + '.',
      items: vals.map(x => [x.a.name, x.v, last(x.a) ? 'newest line ' + usDate(last(x.a)) : '']), total };
  }

  /* books = { accounts, txns, journals, isUncat(t), isCardPay(t), dups(lines) }
     -> null (leave it to the rest of the chat) or { say, ids?, items?: [[label, amount, small]], note?, choices?: [{label, pick}], total? } */
  function answer(u, books, today, pick) {
    const k = u.kind;
    const none = name => ({ say: 'I found no payee, category or account called “' + name + '”' + (u.label ? ' ' + u.label : '') + '. How does the bank write it?' });
    const choose = (name, list) => ({ say: '“' + name + '” fits more than one thing. Which one do you mean?', choices: list.map(p => ({ label: p.label, pick: p })) });
    if (k === 'paid' || k === 'got' || k === 'last' || k === 'count' || k === 'did') {
      if (pick) return named(books, u, pick);
      const r = resolve(books, u.name, k === 'got' ? 'got' : 'paid', u.thing);
      if (!r) return null;
      if (r.many) return choose(u.name, r.many);
      if (r.none) return u.soft ? null : none(u.name);   // "how much is a new roof" is for the AI
      return named(books, u, r.pick);
    }
    if (k === 'owe' || k === 'balance' || k === 'whichbank') {
      const all = k === 'owe' && /^(?:$|(?:all )?(?:of )?(?:the |my |our )?(?:all )?(?:credit )?cards?$|it all$)/.test(u.name);
      let list;
      if (pick) list = [accOf(books, pick.id)];
      else if (all) list = books.accounts.filter(isCard);
      else list = regsFor(books, u.name, k === 'owe' ? a => a.type === 'liability' : k === 'whichbank' ? a => a.type === 'liability' : null);
      if (!list.length) {
        if (k === 'balance') return null;   // "balance on the roof job"
        if (all) return { say: 'There are no credit cards in these books yet.' };
        const have = books.accounts.filter(a => isReg(a) && a.type === 'liability');
        return { say: 'I found no card or loan called “' + u.name + '”.' + (have.length ? ' Which one do you mean?' : ''), choices: have.slice(0, 6).map(a => ({ label: a.name, pick: { type: 'acct', id: a.id, label: a.name } })) };
      }
      if (list.length > 1 && !all) return choose(u.name, list.map(a => ({ type: 'acct', id: a.id, label: a.name })));
      if (k !== 'whichbank') return balances(books, u, today, list, k === 'owe');
      const a = list[0], paid = paymentsTo(books, a, u), by = new Map(), unknown = [];
      paid.forEach(t => {
        const from = t.categoryId === a.id ? accOf(books, t.accountId) : accOf(books, t.categoryId);
        if (!from.sys && (from.type === 'asset' || from.type === 'equity')) { const g = by.get(from.name) || { n: 0, v: 0 }; g.n++; g.v = sum([g.v, Math.abs(t.amount)]); by.set(from.name, g); } else unknown.push(t);
      });
      if (!paid.length) return { say: 'I found no payment to ' + a.name + when(u) + '.', note: unsorted(books, a.name, u) };
      const banks = Array.from(by.entries());
      const note = [unknown.length ? 'For ' + plural(unknown.length, 'payment') + ' the books don’t say yet which account paid.' : '', unsorted(books, a.name, u)].filter(Boolean).join(' ');
      if (!banks.length) return { say: 'The books don’t say yet which account paid ' + a.name + when(u, paid) + '.', ids: ids(paid), note: unsorted(books, a.name, u) };
      return { say: a.name + ' was paid from ' + banks.map(([n, g]) => n + ' (' + plural(g.n, 'payment') + ', ' + money(g.v) + ')').join(' and ') + when(u, paid) + '.', ids: ids(paid), note };
    }
    if (k === 'bank') {
      const list = books.accounts.filter(a => isReg(a) && a.type === 'asset' && a.detail === 'bank');
      return list.length ? balances(books, u, today, list, false) : { say: 'There are no bank accounts in these books yet.' };
    }
    if (k === 'income' || k === 'expenses' || k === 'profit' || k === 'made') {
      const x = u.from || u.to ? u : Object.assign({}, u, { from: today.slice(0, 4) + '-01-01', to: today, label: 'this year' });
      const p = pl(books, x), dates = when(x), note = k === 'expenses' ? unsorted0(books, x) : [depositNote(books, x), unsorted0(books, x)].filter(Boolean).join(' ');
      const lines = list => newest(real(books).filter(t => within(t, x) && list.some(l => l.id === t.categoryId)));
      if (k === 'income') return { say: 'Your income' + dates + ' was ' + money(p.ti) + ', as on the Profit & Loss.', items: p.inc.map(l => [l.name, l.v]), ids: ids(lines(p.inc)), note, total: p.ti };
      if (k === 'expenses') return { say: 'Your expenses' + dates + ' were ' + money(p.te) + ', as on the Profit & Loss.', items: p.exp.map(l => [l.name, l.v]), note, total: p.te };
      if (!p.inc.length && !p.exp.length) return { say: 'Nothing is filed as income or an expense' + dates + ' yet, so the profit shows ' + money(0) + '.', note: note || 'The books go through ' + usDate(through(books)) + '.', total: 0 };
      const result = p.net < 0 ? 'a loss of ' + money(-p.net) : 'a profit of ' + money(p.net);
      const items = p.inc.map(l => [l.name, l.v, 'income']).concat(p.exp.map(l => [l.name, l.v, 'expense']));
      return { say: (k === 'made' ? 'Income' + dates + ' was ' + money(p.ti) + ' and expenses ' + money(p.te) + ', which leaves ' + result + '.' : 'You have ' + result + dates + ': income ' + money(p.ti) + ' less expenses ' + money(p.te) + '.'), items, note, total: p.net };
    }
    if (k === 'deposits') {
      const list = newest(real(books).filter(t => within(t, u) && t.amount > 0 && t.source !== 'income' && !t.transferWith && accOf(books, t.accountId).detail === 'bank' && accOf(books, t.categoryId).type !== 'asset'));
      if (!list.length) return { say: 'I found no deposits' + when(u) + '.' };
      const total = sum(list.map(t => t.amount));
      return { say: money(total) + ' was deposited in the bank' + when(u, list) + ': ' + plural(list.length, 'deposit') + ', not counting moves between your own accounts.', ids: ids(list), note: depositNote(books, u), total };
    }
    if (k === 'dups') {
      let x = u;
      if (!u.from && !u.to) { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 90); x = Object.assign({}, u, { from: d.toISOString().slice(0, 10), to: today, label: 'the last 90 days' }); }
      const want = words(u.name).filter(w => !DROP.has(w));
      const found = books.dups(books.txns.filter(t => !t.ignored && within(t, x))).filter(d => !want.length || hasWords(words(d.t.payee), want));
      const rule = 'I look for the same amount, payee and account within 3 days.';
      if (!found.length) return { say: 'I found no double charges' + (want.length ? ' from ' + u.name : '') + when(x) + '.', note: rule };
      return { say: 'I found ' + plural(found.length, 'possible double charge') + when(x) + '.', ids: ids(newest(found.flatMap(d => [d.t, d.other]))), note: rule + ' Both lines of each are listed.' };
    }
    if (k === 'whatfor') {
      const list = newest(real(books).filter(t => within(t, u) && Math.abs(Math.abs(t.amount) - u.amount) <= (u.amount % 1 ? 0.001 : 0.995)));
      if (!list.length) return { say: 'I found no transaction of ' + money(u.amount) + when(u) + '.' };
      if (list.length > 1) return { say: 'There are ' + list.length + ' transactions of ' + money(u.amount) + when(u, list) + '. Here they are.', ids: ids(list) };
      const t = list[0], cat = books.isUncat(t) ? 'with no category yet' : 'filed under ' + accOf(books, t.categoryId).name;
      return { say: money(Math.abs(t.amount)) + ' on ' + usDate(t.date) + (t.amount < 0 ? ' went to ' : ' came from ') + t.payee + ' (' + (accOf(books, t.accountId).name || '') + '), ' + cat + (t.memo && t.memo !== t.payee ? '. Memo: ' + t.memo.slice(0, 100) : '') + '.', ids: ids(list) };
    }
    return null;
  }
  // payments with no category are on the Profit & Loss as Uncategorized Expense: in the total, but maybe not all expenses
  function unsorted0(books, x) {
    const n = books.txns.filter(t => !t.ignored && !t.matchOf && t.source !== 'opening' && t.source !== 'income' && t.amount < 0 && within(t, x) && books.isUncat(t)).length;
    return n ? plural(n, 'payment') + ' in these dates ' + (n === 1 ? 'has' : 'have') + ' no category yet; the Profit & Loss counts ' + (n === 1 ? 'it' : 'them') + ' as Uncategorized Expense.' : '';
  }

  /* "all home depot is repairs", "why best buy is travel", "best buy is not travel": the words end in a category and start with a
     payee in the books. -> { cat, lines } or null. */
  function about(books, name, catName) {
    const cats = books.accounts.filter(isCat), key = words(catName).join(' ');
    let fit = cats.filter(a => words(a.name).join(' ') === key);
    if (!fit.length && key) fit = cats.filter(a => hasWords(words(a.name), key.split(' ')));
    if (fit.length !== 1) return null;
    const want = words(name).filter(w => !DROP.has(w));
    if (!want.length || want.some(w => POINTING.test(w))) return { cat: fit[0], lines: [] };
    return { cat: fit[0], lines: newest(real(books).filter(t => hasWords(words(t.payee + ' ' + (t.origPayee || '')), want))) };
  }
  // "why best buy is travel" -> the category at the end, the name before it
  function whyParts(books, rest) {
    const w = rest.split(' ').filter(Boolean);
    for (let i = 1; i < w.length; i++) {
      const tail = w.slice(i).join(' '), key = words(tail).join(' ');
      if (!books.accounts.some(a => isCat(a) && words(a.name).join(' ') === key)) continue;
      const name = w.slice(0, i).join(' ').replace(/^(?:(?:is|was|are|were|did) )+/, '').replace(/(?: (?:is|was|are|were|in|under|as|put|filed|listed|go|goes|there|here))+$/, '');
      return { name, cat: tail };
    }
    return null;
  }

  root.LedgerAskBooks = { parse, resolve, answer, about, whyParts, money };
})(typeof window !== 'undefined' ? window : globalThis);
