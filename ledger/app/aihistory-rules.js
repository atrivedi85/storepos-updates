/* "Done by the AI" (Dec 23 2026): the parts that need no screen. Which lines the program filed by itself and nobody has changed,
   which of them are worth a look and why, how they group by category and payee, and the reason in plain words.
   No DOM, nothing changes here. The page is aihistory.js. Tested by ledger/test/aihistory.test.mjs.
   A line filed by the program has t.auto = { cat, why, src, at, run, big, ok }; lines from before have only cat and why. */
(function (root) {
  'use strict';
  const BIG = 2500;
  const money = n => '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const cents = list => list.reduce((s, t) => s + Math.round(Math.abs(t.amount) * 100), 0) / 100;
  const pad = n => String(n).padStart(2, '0');
  const dayOf = ms => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };

  // still where the program put it: a line the person has moved since is not the AI's any more
  const filed = t => !!t.auto && !t.ignored && !t.matchOf && t.categoryId === t.auto.cat;
  // when it was filed, or 0 when the books did not keep that (the last run's time is known for its own lines)
  const filedAt = (t, last) => (t.auto && (t.auto.at || (last && t.auto.run && last.id === t.auto.run && last.at))) || 0;
  // the day it counts for in "this week" / "this month"
  const dayFiled = (t, last) => { const at = filedAt(t, last); return at ? dayOf(at) : t.date; };
  // the first day of the period: the week starts on Sunday
  function since(period, today) {
    if (period === 'month') return today.slice(0, 7) + '-01';
    if (period !== 'week') return '';
    const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() - d.getDay());
    return dayOf(d.getTime());
  }

  // where the reason came from; older lines only have the words
  function source(t) {
    const a = t.auto || {}; if (a.src) return a.src;
    const w = a.why || '';
    if (/^Your rule/.test(w)) return 'rule';
    if (/^(You put this payee|Same as before)/.test(w)) return 'past';
    if (/^(Recognized |A business I recognize|Merchant category|Bank describes)/.test(w)) return 'list';
    return '';
  }
  const sentence = s => String(s || '').trim().replace(/[.\s]+$/, '');
  /* info = S.payeeInfo[payee] or nothing. -> { text, url, site } */
  function reason(t, info) {
    const src = source(t), why = sentence((t.auto || {}).why), looked = info && (src === 'web' || src === 'ai' || !src);
    const url = looked && /^https?:\/\//i.test(info.url || '') ? info.url : '';
    const with_ = head => (why ? head + '. ' + why : head);
    let text = why;
    if (src === 'web') text = info && info.what ? 'Looked up: ' + sentence(info.what) : why ? 'Looked up: ' + why.replace(/^Looked up: /, '') : 'Looked up on the internet';
    else if (src === 'ai') text = why ? 'The AI: ' + why : 'The AI was sure';
    else if (src === 'past') text = with_('Same as you did before');
    else if (src === 'list') text = with_('Known business');
    else if (src === 'rule') { const m = /“(.+)”/.exec(why); text = 'Your Bank Rule' + (m ? ': “' + m[1] + '”' : ''); }
    else if (src === 'answer') text = with_('From an answer you gave');
    else if (src === 'bounce') text = why || 'A returned payment';
    return { text: text || 'No reason was saved', url, site: url ? info.site || url : '' };
  }

  /* books = { txns, accounts, payeeInfo, auto }; o = { key(t) -> the payee, norm(payee) }
     -> the history of each payee and the categories the program made */
  function context(books, o) {
    const history = new Map();
    books.txns.forEach(t => {
      if (t.ignored || t.matchOf || t.source === 'opening') return;
      const k = o.key(t); let l = history.get(k); if (!l) history.set(k, l = []); l.push(t);
    });
    const made = new Set(books.accounts.filter(a => a.auto || a.made || a.byAI).map(a => a.id));
    (((books.auto || {}).last || {}).changes || []).forEach(c => ((c.accounts || {}).items || []).forEach(x => { if (x.b === undefined && x.a) made.add(x.id); }));
    return { history, made, stats: new Map() };
  }
  const median = list => { const s = list.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  // why one line (not checked yet) is worth a look -> [kind]
  function flags(t, k, books, cx, o) {
    const out = [], a = t.auto, amt = Math.abs(t.amount), all = cx.history.get(k) || [];
    if (a.big || t.amount < -BIG) out.push({ kind: 'big', amt });
    let s = cx.stats.get(k);
    if (!s) {
      // new: every line of this payee was filed in one run of the program, and none was checked
      const first = all.every(x => filed(x) && !x.auto.ok && !!x.auto.run && x.auto.run === all[0].auto.run && ['rule', 'past', 'answer', 'bounce'].indexOf(source(x)) < 0);
      const sums = all.filter(x => x.categoryId && !(o.uncat && o.uncat(x))).map(x => Math.abs(x.amount));
      cx.stats.set(k, s = { first, sums, usual: sums.length >= 4 ? median(sums) : 0 });
    }
    if (s.first) out.push({ kind: 'new' });
    const info = (books.payeeInfo || {})[o.norm(t.payee)];
    const conf = a.conf || (source(t) === 'web' && info && info.conf) || '';
    if (conf === 'medium' || conf === 'low') out.push({ kind: 'unsure' });
    if (a.made || cx.made.has(t.categoryId)) out.push({ kind: 'made' });
    // much more than the other lines of this payee (at least three others)
    if (s.usual && amt > s.usual * 3 && amt - s.usual >= 200) out.push({ kind: 'large', amt, usual: s.usual });
    return out;
  }
  // the reasons of a row's lines, in plain words
  function words(list, catName) {
    const by = new Map(); list.forEach(f => { if (!by.has(f.kind)) by.set(f.kind, []); by.get(f.kind).push(f); });
    const out = [], most = l => l.reduce((a, b) => (b.amt > a.amt ? b : a));
    if (by.has('big')) { const l = by.get('big'); out.push(l.length > 1 ? l.length + ' big ones, the largest ' + money(most(l).amt) : 'A big one: ' + money(l[0].amt)); }
    if (by.has('large')) { const x = most(by.get('large')); out.push(money(x.amt) + ' is much more than usual for this payee (usually about ' + money(x.usual) + ')'); }
    if (by.has('new')) out.push('First time this payee is in your books');
    if (by.has('unsure')) out.push('The AI was not completely sure');
    if (by.has('made')) out.push('“' + catName + '” is a category the program made itself');
    return out;
  }

  /* Everything the page shows. o also has: today, period ('week'|'month'|'all'), cat, q, open (only not checked).
     -> { total: { n, sum, worth, unchecked }, shown: { n }, worth: [row], cats: [{ catId, name, n, sum, rows }] }
     row = { id, key, catId, payee, lines, n, sum, first, last, filed, checked, flags (lines), reasons }; biggest first. */
  function build(books, o) {
    const last = (books.auto || {}).last, names = new Map(books.accounts.map(a => [a.id, a.name]));
    const cx = context(books, o), rows = new Map(), from = since(o.period, o.today), q = String(o.q || '').trim().toLowerCase();
    const total = { n: 0, sum: 0, worth: 0, unchecked: 0 }; let sumC = 0, shown = 0;
    books.txns.forEach(t => {
      if (!filed(t)) return;
      const k = o.key(t), f = t.auto.ok ? [] : flags(t, k, books, cx, o);
      total.n++; sumC += Math.round(Math.abs(t.amount) * 100); if (!t.auto.ok) total.unchecked++; if (f.length) total.worth++;
      if (o.cat && t.categoryId !== o.cat) return;
      if (from && dayFiled(t, last) < from) return;
      if (o.open && t.auto.ok) return;
      if (q && (t.payee + ' ' + (t.origPayee || '') + ' ' + (t.memo || '')).toLowerCase().indexOf(q) < 0) return;
      shown++;
      const id = t.categoryId + '|' + k;
      let r = rows.get(id);
      if (!r) rows.set(id, r = { id, key: k, catId: t.categoryId, payee: t.payee, lines: [], flags: [], worthN: 0 });
      r.lines.push(t); if (f.length) { r.worthN++; r.flags.push(...f); }
    });
    total.sum = sumC / 100;
    const list = Array.from(rows.values()).map(r => {
      const dates = r.lines.map(t => t.date).sort(), newest = r.lines.reduce((a, b) => (b.date > a.date ? b : a));
      // the reason of the newest line that is still to check, else of the newest
      const open = r.lines.filter(t => !t.auto.ok);
      return Object.assign(r, { payee: newest.payee, n: r.lines.length, sum: cents(r.lines), first: dates[0], last: dates[dates.length - 1],
        filed: Math.max(...r.lines.map(t => filedAt(t, last))), checked: r.lines.length - open.length,
        line: (open.length ? open : r.lines).reduce((a, b) => (b.date > a.date ? b : a)), reasons: words(r.flags, names.get(r.catId) || '') });
    }).sort((a, b) => b.sum - a.sum || b.n - a.n || a.payee.localeCompare(b.payee));
    const cats = new Map();
    list.filter(r => !r.worthN).forEach(r => {
      let c = cats.get(r.catId); if (!c) cats.set(r.catId, c = { catId: r.catId, name: names.get(r.catId) || '', rows: [] });
      c.rows.push(r);
    });
    cats.forEach(c => { const lines = c.rows.flatMap(r => r.lines); c.n = lines.length; c.sum = cents(lines); });
    return { total, shown: { n: shown }, worth: list.filter(r => r.worthN), cats: Array.from(cats.values()).sort((a, b) => b.sum - a.sum || a.name.localeCompare(b.name)) };
  }

  // typed in the chat: "show me what the AI did", "what did you do by yourself", "show me the automatic ones"
  function asks(text) {
    let t = String(text || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < 3; i++) t = t.replace(/^(?:please|ok|okay|so|and|hey|now|can you|could you) (?=.)/, '').replace(/ (?:please|thanks|thank you|today|so far)$/, '');
    const who = '(?:the ai|ai|you|the program|the app|it)', alone = '(?: (?:by (?:yourself|itself)|on (?:your|its) own|by you|automatically|for me))';
    const show = '(?:(?:show|list|let me see|see|open|pull up)(?: me)? )';
    return new RegExp('^' + show + '?(?:everything |all )?what ' + who + ' (?:did|has done|have done|sorted|filed)' + alone + '?$').test(t) ||
      new RegExp('^what (?:did|has|have) ' + who + ' (?:do|done|sort|sorted|file|filed)' + alone + '?$').test(t) ||
      new RegExp('^' + show + '?(?:all )?(?:(?:of )?the |my )?(?:automatic|automatically (?:done|filed|sorted)|auto) (?:ones|transactions|lines|entries)$').test(t) ||
      new RegExp('^' + show + '?(?:all )?(?:the )?(?:ones|transactions|lines|everything) (?:that )?(?:were )?(?:done |sorted |filed )?(?:by the ai|the ai (?:did|sorted|filed)|you (?:did|sorted|filed)' + alone + '?|automatically)$').test(t) ||
      new RegExp('^' + show + '?(?:the )?done by (?:the )?ai$').test(t);
  }

  root.LedgerAIHistoryRules = { BIG, filed, filedAt, dayFiled, dayOf, since, source, reason, build, asks };
})(typeof window !== 'undefined' ? window : globalThis);
