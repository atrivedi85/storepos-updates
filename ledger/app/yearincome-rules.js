/* Ledger Desk: "record the income for the whole year" from the bank deposits. Pure rules, no screen, no AI.
   yearincome.js draws it. Tested by ledger/test/yearincome.test.mjs.

   The books keep their model: the deposit line stays on the bank account under "Bank Deposits (not income)", and income is a second
   line on the deposits account ({source:'income', accountId: deposits, categoryId: an income category}). The entries made here also
   carry yearInc = { run, at, k, month, ids, sig, off }: which deposit lines they cover (ids, and date|account|cents in case a line
   is brought in again under a new id) and which hand-typed income was taken off (off: [[entry id, cents]]).
   All money is counted in cents. */
(function (root) {
  'use strict';
  const C = () => root.LedgerCore;
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const NAMES = MONTHS.map(m => m[0].toUpperCase() + m.slice(1));
  const cents = n => Math.round(n * 100);
  const pad = n => String(n).padStart(2, '0');
  const lastDay = (y, m) => y + '-' + pad(m) + '-' + pad(new Date(Date.UTC(y, m, 0)).getUTCDate());
  const monthName = k => NAMES[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4);

  // "Jan – Nov 2026", "October 2026"
  function periodLabel(p) {
    const a = +p.from.slice(5, 7), b = +p.to.slice(5, 7), y = p.from.slice(0, 4);
    return a === b ? NAMES[a - 1] + ' ' + y : NAMES[a - 1].slice(0, 3) + ' – ' + NAMES[b - 1].slice(0, 3) + ' ' + y;
  }
  const period = (y, a, b) => { const p = { from: y + '-' + pad(a) + '-01', to: lastDay(y, b) }; p.label = periodLabel(p); return p; };
  // the choices when no period was said
  function choices(today, earlier) {
    const y = +today.slice(0, 4), m = +today.slice(5, 7), prev = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
    const list = [['Whole year so far', period(y, 1, 12)], ['Through last month', period(prev.y, 1, prev.m)], ['Last month only', period(prev.y, prev.m, prev.m)]];
    (earlier || []).filter(e => e < y).forEach(e => list.push(['All of ' + e, period(e, 1, 12)]));
    return list.map(x => ({ label: x[0] + ' (' + x[1].label + ')', period: x[1] }));
  }

  // ---------------- reading the words ----------------
  const MON = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)';
  const monthNo = w => MONTHS.findIndex(m => m.slice(0, 3) === w.slice(0, 3)) + 1;
  const YEAR = '(20\\d\\d)';
  // takes the dates out of the words. -> { rest, period | null }
  function takePeriod(t, today) {
    const Y = +today.slice(0, 4), M = +today.slice(5, 7);
    const yearOf = (y, m) => (y ? +y : m > M ? Y - 1 : Y);
    let p = null;
    const take = (re, make) => { if (p) return; const x = new RegExp(re).exec(t); if (!x) return; const got = make(x); if (!got) return; p = got; t = (t.slice(0, x.index) + ' ' + t.slice(x.index + x[0].length)).replace(/\s+/g, ' ').trim(); };
    take('\\b(?:from )?' + MON + '(?: ' + YEAR + ')? (?:to|through|thru|until|till) ' + MON + '(?: ' + YEAR + ')?\\b', x => {
      const a = monthNo(x[1]), b = monthNo(x[3]), y = x[4] || x[2] ? +(x[4] || x[2]) : yearOf('', b); return a <= b ? period(y, a, b) : null;
    });
    take('\\b(?:up to|up through|up until|through|thru|until|till) (?:the )?(?:end of )?(?:last month)\\b', () => { const q = M === 1 ? [Y - 1, 12] : [Y, M - 1]; return period(q[0], 1, q[1]); });
    take('\\b(?:up to|up through|up until|through|thru|until|till|to) (?:the )?(?:end of )?(?:the month of )?' + MON + '(?: (?:of )?' + YEAR + ')?\\b', x => { const m = monthNo(x[1]); return period(yearOf(x[2], m), 1, m); });
    take('\\b(?:for |in |of )?(?:the )?last month(?:s)?\\b', () => { const q = M === 1 ? [Y - 1, 12] : [Y, M - 1]; return period(q[0], q[1], q[1]); });
    take('\\b(?:for |in |of )?(?:this|the current) month(?:s)?\\b', () => period(Y, M, M));
    take('\\b(?:for |in |of )?(?:the month of )?' + MON + '(?: (?:of )?' + YEAR + ')?(?:s)?\\b', x => { const m = monthNo(x[1]); return period(yearOf(x[2], m), m, m); });
    take('\\b(?:for |in |of )?(?:the )?(?:(?:whole|entire|full|complete) )?(?:of )?last years?\\b', () => period(Y - 1, 1, 12));
    take('\\b(?:for |in |of )?(?:(?:the )?(?:whole|entire|full|complete|all) (?:of )?(?:the )?(?:year )?)?' + YEAR + '(?:s)?\\b', x => period(+x[1], 1, 12));
    take('\\b(?:for |in |of )?(?:the )?(?:(?:(?:whole|entire|full|complete|all) (?:of )?)?(?:this |the current |the )?years?|ytd|year to date)(?: (?:so far|to date))?\\b', () => period(Y, 1, 12));
    return { rest: t, period: p };
  }
  const PLAIN = new Set(('the my our your all of for up to as in into from on a and also now please it them that those these bank deposit deposits deposited money so far books ' +
    'whole entire full year each every month months monthly by thanks ai can you we i have has need needs well too').split(' '));
  const LEAD = '(?:(?:please|ok|okay|now|also|and|so|hey|ai) )*(?:(?:can|could|would|will) you (?:please )?|i (?:will |am going to )?(?:want|need|would like|will|have)(?: you)? to |(?:you )?(?:need|have) to |lets |let us |go ahead and |help me )?';
  const clean = q => String(q || '').toLowerCase().replace(/[’']/g, '').replace(/[.!?,;:"“”()]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/ (?:please|thanks|thank you)$/, '');
  /* -> { kind: 'record', period } (period null = ask which) | { kind: 'undo', period } | null. Only sentences that are wholly understood. */
  function parse(q, today) {
    const raw = String(q || '').trim(); if (!raw || raw.length > 160) return null;
    const t = clean(raw);
    const u = new RegExp('^' + LEAD + '(?:undo|take back|take out|reverse|remove|delete)\\b(.*)$').exec(t);
    if (u) {
      const d = takePeriod(u[1].trim(), today);
      if (!/\b(?:income|sales|revenue)\b/.test(d.rest)) return null;
      const left = d.rest.replace(/\b(?:income|sales|revenue)\b/g, ' ').split(' ').filter(w => w && !PLAIN.has(w) && !/^(?:recorded|recording|record|entry|entries|lines|line|did|just)$/.test(w));
      return left.length ? null : { kind: 'undo', period: d.period };
    }
    const m = new RegExp('^' + LEAD + '(?:record|put|book|enter|add|count|log|mark|make|post)\\b(.*)$').exec(t);
    if (!m) return null;
    const d = takePeriod(m[1].trim(), today);
    // "record income", "record the deposits as income", "put the deposits under sales"
    const said = /\b(?:income|incomes|sales|revenue)\b/;
    if (!said.test(d.rest)) return null;
    const verb = /^(?:record|book|post)$/.test((t.match(/\b(record|put|book|enter|add|count|log|mark|make|post)\b/) || [])[1]);
    if (!verb && !/\bdeposit/.test(d.rest) && !d.period) return null;   // "add sales" alone could mean anything
    const left = d.rest.replace(/\b(?:incomes?|sales|revenue)\b/g, ' ').split(' ').filter(w => w && !PLAIN.has(w));
    return left.length ? null : { kind: 'record', period: d.period };
  }

  // ---------------- what kind of deposit a line is ----------------
  const words = t => [t.payee, t.memo, t.origPayee && t.origPayee !== t.payee ? t.origPayee : ''].filter(Boolean).join(' ');
  // card processors and booking sites whose payouts are sales
  const PAYERS = [
    ['Stripe', /\bstripe\b/i], ['Square', /\bsquare(?: inc|\s*\*|\b(?=.*\b(?:transfer|deposit|sq\d))|$)|\bsq \*|\bsquareup\b/i], ['Clover', /\bclover\b/i], ['Toast', /\btoast\b/i],
    ['PayPal', /\bpaypal\b/i], ['Shopify', /\bshopify\b/i], ['Heartland', /\bheartland\b/i], ['Worldpay', /\bworldpay\b|\bvantiv\b/i], ['Elavon', /\belavon\b/i], ['Global Payments', /\bglobal payments?\b|\bglobal pay\b/i],
    ['TSYS', /\btsys\b|\btransfirst\b/i], ['Kurv', /\bkurv\b/i], ['Card processor', /\bfiserv\b|\bbankcard\b|\bbnkcd\b|\bmtot dep|\bmerch(?:ant)?\s*(?:bank ?card|bankcd|services?|svcs?|srvcs?|setl|settle\w*|dep(?:osit)?s?)\b|\bcard processing\b/i],
    ['American Express', /\b(?:american express|amex)\b.*\b(?:settle\w*|setl\w*)\b|\bamex epayment\b.*\bsettle/i], ['Discover', /\bdiscover\b.*\b(?:settle\w*|setl\w*|network)\b/i],
    ['Booking.com', /\bbooking\s?\.?\s?com\b|\bbooking b ?v\b/i], ['Expedia', /\bexpedia\b/i], ['Airbnb', /\bairbnb\b/i], ['Agoda', /\bagoda\b/i], ['Vrbo', /\bvrbo\b|\bhomeaway\b/i],
    ['Hotels.com', /\bhotels\.com\b/i], ['Priceline', /\bpriceline\b/i], ['Hotelbeds', /\bhotelbeds\b/i], ['DoorDash', /\bdoordash\b/i], ['Uber Eats', /\buber\s*(?:eats)?\b.*\b(?:edi|payments?|payout)\b|\buber eats\b/i], ['Grubhub', /\bgrubhub\b/i]
  ];
  const NOT = [
    ['Returned or reversed payment', /\brevers(?:al|ed|e)\b|\breturn(?:ed)?\s+(?:check|chk|item|deposit|payment|debit|ach)\b|\b(?:check|chk|item|deposit|payment|debit|ach|eft)\b.*\breturn(?:ed)?\b|\bnsf\b|\bchargeback\b/i],
    ['A refund', /\brefund\w*\b|\brebate\b|\bcredit voucher\b|\btax ref\b|\bcash ?back\b/i],
    ['Loan money', /\bloan\b|\blending\b|\bline of credit\b|\bloc advance\b|\bcash advance\b|\bsba\b|\beidl\b|\bppp\b|\bsquare capital\b|\bkabbage\b|\bondeck\b/i],
    ['Money you put in', /\bowners?\s+(?:contribution|deposit|investment|funds|loan|capital)\b|\bcapital contribution\b|\bfrom personal\b|\bpersonal funds\b/i],
    ['Bank test deposit', /\bacctverify\b|\baccount verif\w*\b|\bmicro ?deposit\b|\btrial (?:credit|deposit)\b/i]
  ];
  const TRANSFER = /\btransfer\b|\bxfer\b|\btrsf\b|\btrf\b|\bzelle\b|\bvenmo\b|\bcash app\b|\bwire\b/i;
  const BETWEEN = /\btransfer\b|\bxfer\b|\btrsf\b|\btrf\b/i;
  const PLACE = /^(?:(?:remote|mobile|counter|cash|atm|branch|teller|night drop|regular|online)\s+)?(?:check\s+)?(?:dep(?:osit)?s?)\b/i;

  // -> { key, label, nameless, check, payer }
  function kindOf(t) {
    const all = words(t), payee = String(t.payee || '');
    const hit = PAYERS.find(x => x[1].test(all));
    if (hit) return { key: 'p:' + hit[0].toLowerCase(), label: hit[0], payer: true };
    const bare = payee.replace(/[#*\d]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (C().isBankWording(payee) || PLACE.test(bare)) {
      const mobile = /\bmobile\b|\bremote\b/i.test(all);
      if (!mobile && (t.checkNum || /\bche?ck\b(?!ing)/i.test(payee))) return { key: 'n:check', label: 'Check deposits', nameless: true, check: true };
      if (TRANSFER.test(all)) return { key: 'n:transfer', label: 'Transfers with no name', nameless: true };
      if (/\binterest\b/i.test(all)) return { key: 'n:interest', label: 'Bank interest', nameless: true, interest: true };
      const label = mobile ? 'Mobile' : /\bcash\b/i.test(all) ? 'Cash' : /\bcounter\b|\bteller\b|\bbranch\b/i.test(all) ? 'Counter' : /\batm\b/i.test(all) ? 'ATM' : 'Unnamed';
      return { key: 'n:' + label.toLowerCase(), label: label + ' deposits', nameless: true };
    }
    let name = payee.replace(/^.*?\borig co name:\s*/i, '').replace(/\s+(?:orig id|co entry|co id|sec|ind id|trace|ccd|ppd|ctx)\b.*$/i, '')
      .replace(/^(?:(?:ach|eft|ccd|ppd|ctx|direct|dir|deposit|dep|credit|payment|from)\b[\s:\-]*)+/i, '');
    const w = name.split(/\s+/).filter(x => x && !/\d/.test(x) && !/^(?:ach|ccd|ppd|ctx|dep|deposit|credit)$/i.test(x)).slice(0, 4);
    name = w.join(' ') || payee;
    const key = C().normPayee(name) || name.toLowerCase();
    return { key: 'y:' + key, label: name.slice(0, 60), check: !!t.checkNum || /\bche?ck\b(?!ing)/i.test(payee) };
  }

  // ---------------- the books ----------------
  const map = accounts => new Map(accounts.map(a => [a.id, a]));
  const depOf = books => books.accounts.find(a => a.sys === 'deposits');
  const sigOf = t => t.date + '|' + t.accountId + '|' + cents(t.amount);
  const salesKey = t => t.date + '|' + cents(t.amount) + '|' + String(t.payee || '').toLowerCase().trim();
  const newest = (a, b) => (b.yearInc ? b.yearInc.at || 0 : 0) - (a.yearInc ? a.yearInc.at || 0 : 0) || b.date.localeCompare(a.date) || (b.seq || 0) - (a.seq || 0);

  // the deposit lines, the income already recorded from them, and which lines that income covers
  function survey(books) {
    const dep = depOf(books), acc = map(books.accounts), live = books.txns.filter(t => !t.ignored);
    const type = id => (acc.get(id) || {}).type;
    const lines = !dep ? [] : live.filter(t => t.categoryId === dep.id && t.amount > 0 && t.source !== 'income' && t.source !== 'opening' && !t.matchOf && type(t.accountId) === 'asset');
    const income = !dep ? [] : live.filter(t => t.accountId === dep.id && t.amount > 0 && type(t.categoryId) === 'income');
    const mine = income.filter(t => t.yearInc), others = income.filter(t => !t.yearInc);
    const covered = new Map(), byId = new Map(lines.map(t => [t.id, t])), everyId = new Set(books.txns.map(t => t.id));
    let moved = 0;
    const gone = [];
    mine.forEach(e => (e.yearInc.ids || []).forEach((id, i) => {
      if (byId.has(id)) covered.set(id, e); else if (everyId.has(id)) moved++; else gone.push([(e.yearInc.sig || [])[i], e]);
    }));
    // a statement brought in again gives its lines new ids: the same date, account and amount stands for the old one
    const free = new Map();
    lines.forEach(t => { if (!covered.has(t.id)) { const k = sigOf(t); if (!free.has(k)) free.set(k, []); free.get(k).push(t); } });
    gone.forEach(([sig, e]) => { const t = (free.get(sig) || []).shift(); if (t) covered.set(t.id, e); });
    // income recorded line by line (Do my books): same date, amount and name, one for one
    const single = new Map();
    others.forEach(e => { const k = salesKey(e); if (!single.has(k)) single.set(k, []); single.get(k).push(e); });
    const matched = new Set();
    lines.forEach(t => { if (covered.has(t.id)) return; const e = (single.get(salesKey(t)) || []).shift(); if (e) { covered.set(t.id, e); matched.add(e.id); } });
    // typed by hand: cannot be tied to lines
    const hand = others.filter(e => !matched.has(e.id)).map(e => ({ id: e.id, date: e.date, payee: e.payee, cents: cents(e.amount) }));
    (books.journals || []).forEach(j => {
      if (!dep) return;
      const d = j.lines.filter(l => l.accountId === dep.id).reduce((s, l) => s + l.cents, 0), inc = -j.lines.filter(l => type(l.accountId) === 'income').reduce((s, l) => s + l.cents, 0);
      if (d > 0 && inc > 0) hand.push({ id: j.id, date: j.date, payee: j.memo || j.description || 'Journal entry', cents: Math.min(d, inc), journal: true });
    });
    return { dep, acc, live, lines, income, mine, others, covered, hand, moved };
  }

  function context(books, s) {
    const own = s.live.length ? books.accounts.filter(a => (a.type === 'asset' || a.type === 'liability') && !a.sys) : [];
    const last4 = a => (/(\d{4})\D*$/.exec(a.name || '') || [])[1];
    const out = new Map();   // money leaving an own account, by cents
    s.live.forEach(t => { if (t.amount < 0 && (s.acc.get(t.accountId) || {}).type === 'asset') { const k = -cents(t.amount); if (!out.has(k)) out.set(k, []); out.get(k).push(t); } });
    const direct = new Map();   // income typed straight into a bank account
    s.live.forEach(t => { if (t.source === 'income' && t.amount > 0 && (s.acc.get(t.accountId) || {}).type === 'asset') { const k = t.accountId + '|' + cents(t.amount); if (!direct.has(k)) direct.set(k, []); direct.get(k).push(t); } });
    const stats = new Map(), kinds = new Map();
    s.lines.forEach(t => {
      const k = kindOf(t); kinds.set(t.id, k);
      let x = stats.get(k.key); if (!x) stats.set(k.key, (x = { amounts: [], months: new Set() }));
      x.amounts.push(cents(t.amount)); x.months.add(t.date.slice(0, 7));
    });
    stats.forEach(x => { x.amounts.sort((a, b) => a - b); x.median = x.amounts[Math.floor((x.amounts.length - 1) / 2)]; });
    const before = new Set(s.income.map(e => (e.yearInc ? e.yearInc.k : kindOf(e).key)));
    return { own, last4, out, direct, stats, kinds, before };
  }
  const dayNo = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;

  // -> { section: 'sales' | 'unsure' | 'not', why }
  function classify(t, books, s, x) {
    const k = x.kinds.get(t.id), all = words(t), not = why => ({ section: 'not', why }), unsure = why => ({ section: 'unsure', why }), sales = why => ({ section: 'sales', why });
    if (cents(t.amount) < 100) return not('Tiny test deposit');
    const bad = NOT.find(n => n[1].test(all)); if (bad) return not(bad[0]);
    const typed = (x.direct.get(t.accountId + '|' + cents(t.amount)) || []).find(e => Math.abs(dayNo(e.date) - dayNo(t.date)) <= 3);
    if (typed) return not('You already typed this as income into ' + (s.acc.get(t.accountId) || {}).name);
    if (!k.payer && TRANSFER.test(all)) {
      const named = x.own.some(a => a.id !== t.accountId && x.last4(a) && new RegExp('(?:^|\\D)' + x.last4(a) + '(?:\\D|$)').test(all));
      const other = (x.out.get(cents(t.amount)) || []).some(o => o.accountId !== t.accountId && Math.abs(dayNo(o.date) - dayNo(t.date)) <= 4 && (BETWEEN.test(words(o)) || BETWEEN.test(all)));
      if (named || other) return not('Moved between your own accounts');
    }
    if (k.payer) return sales('Card or booking company payout');
    if (k.check) return unsure('A check: it could be a sale, a refund or your own money');
    if (k.interest) return unsure('Bank interest: it is income, but not sales');
    const st = x.stats.get(k.key), big = st.amounts.length > 1 && cents(t.amount) > Math.max(1000000, st.median * 8);
    if (x.before.has(k.key)) return big ? unsure('Much bigger than usual for this name') : sales('You recorded this as income before');
    if (k.nameless) return unsure('No name on the deposit, so I cannot tell what it was');
    if (TRANSFER.test(all)) return unsure('A transfer, and I cannot see where it came from');
    if (st.amounts.length >= 3 && st.months.size >= 2) return big ? unsure('Much bigger than usual for this name') : sales('Comes in regularly from the same name');
    return unsure(st.amounts.length === 1 ? 'Came only once' : 'Came only a few times');
  }

  const SECTIONS = ['sales', 'unsure', 'not'];
  /* Everything the table shows for one period.
     books = { accounts, txns, journals, storeOf(t) } */
  function analyse(books, p, today) {
    const s = survey(books), x = context(books, s), inP = t => t.date >= p.from && t.date <= p.to;
    const rows = new Map(), recorded = new Map();
    let alreadyN = 0, alreadyCents = 0;
    s.lines.forEach(t => {
      if (!inP(t)) return;
      const e = s.covered.get(t.id);
      if (e) { alreadyN++; alreadyCents += cents(t.amount); recorded.set(e.id, e); return; }
      const c = classify(t, books, s, x), k = x.kinds.get(t.id), store = books.storeOf ? books.storeOf(t) || '' : '';
      const key = c.section + '|' + k.key + '|' + store;
      let r = rows.get(key);
      if (!r) rows.set(key, (r = { key, section: c.section, k: k.key, label: k.label, store, lines: [], cents: 0, whys: new Set() }));
      r.lines.push(t); r.cents += cents(t.amount); r.whys.add(c.why);
    });
    // income recorded here for these dates, also when its lines are no longer there
    s.mine.forEach(e => { if (inP(e)) recorded.set(e.id, e); });
    const list = Array.from(rows.values()).sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) || b.cents - a.cents || a.label.localeCompare(b.label));
    list.forEach(r => { r.why = Array.from(r.whys).join('. '); delete r.whys; r.cat = usualCategory(books, s, r.k); });
    // hand-typed income in these dates (later in the same year too, not ticked)
    const used = new Map();
    s.mine.forEach(e => (e.yearInc.off || []).forEach(([id, c]) => used.set(id, (used.get(id) || 0) + c)));
    const hand = s.hand.filter(h => h.date >= p.from && h.date <= p.from.slice(0, 4) + '-12-31')
      .map(h => Object.assign({}, h, { left: h.cents - (used.get(h.id) || 0), later: h.date > p.to }))
      .filter(h => h.left > 0).sort((a, b) => a.date.localeCompare(b.date));
    // never more than the deposits account holds, in all and by the end of the period
    // hand-typed income that was taken off and then deleted: that money is counted nowhere until it is recorded again
    const still = new Set(s.hand.map(h => h.id).concat(s.others.map(e => e.id)));
    const lost = s.mine.filter(inP).reduce((n, e) => n + (e.yearInc.off || []).reduce((m, [id, c]) => m + (still.has(id) ? 0 : c), 0), 0);
    let allowed = 0;
    if (s.dep) {
      const all = s.live.concat(books.journals || []), bal = opts => cents(C().natural(s.dep, C().debits(all, opts)[s.dep.id]));
      allowed = Math.max(0, Math.min(bal(), bal({ to: p.to })));
    }
    return { period: p, rows: list, hand, allowed, lost, moved: s.moved, already: { n: alreadyN, cents: alreadyCents }, recorded: Array.from(recorded.values()).sort(newest), category: usualCategory(books, s, ''), today };
  }
  // the income category used before for this kind, else the newest one used, else "Sales"
  function usualCategory(books, s, k) {
    const ok = id => { const a = s.acc.get(id); return !!a && a.type === 'income' && !a.archived; };
    const past = s.income.filter(e => ok(e.categoryId)).sort(newest);
    const same = k && past.find(e => (e.yearInc ? e.yearInc.k : kindOf(e).key) === k);
    if (same) return same.categoryId;
    if (past.length) return past[0].categoryId;
    const incomes = books.accounts.filter(a => a.type === 'income' && !a.archived && !a.sys);
    return ((incomes.find(a => a.name === 'Sales') || incomes[0] || {}).id) || '';
  }

  /* What pressing the button would record. pick = { on: {rowKey: bool}, cat: {rowKey: id}, hand: {id: bool}, all: categoryId }
     -> { entries, total, months: [[ 'YYYY-MM', cents ]], selected, off, trimmed } (cents, except entry.amount) */
  function compute(a, pick) {
    pick = pick || {};
    const isOn = r => (pick.on && r.key in pick.on ? pick.on[r.key] : r.section === 'sales');
    const catOf = r => (pick.cat && pick.cat[r.key]) || pick.all || r.cat;
    const buckets = new Map();
    a.rows.forEach(r => {
      if (!isOn(r)) return;
      r.lines.forEach(t => {
        const month = t.date.slice(0, 7), cat = catOf(r), key = month + '|' + r.k + '|' + r.store + '|' + cat;
        let b = buckets.get(key);
        if (!b) buckets.set(key, (b = { month, k: r.k, label: r.label, store: r.store, cat, ids: [], sig: [], off: [], cents: 0, sum: 0, n: 0, last: '' }));
        b.ids.push(t.id); b.sig.push(sigOf(t)); b.cents += cents(t.amount); b.sum += cents(t.amount); b.n++; if (t.date > b.last) b.last = t.date;
      });
    });
    const list = Array.from(buckets.values()).sort((x, y) => x.month.localeCompare(y.month) || y.sum - x.sum);
    const selected = list.reduce((s, b) => s + b.cents, 0);
    // take off what was typed by hand: from its own month first, then the months before it, then after
    let off = 0;
    a.hand.forEach(h => {
      if (!(pick.hand && h.id in pick.hand ? pick.hand[h.id] : !h.later)) return;
      const m = h.date.slice(0, 7), order = list.filter(b => b.month === m).concat(list.filter(b => b.month < m).reverse(), list.filter(b => b.month > m));
      let rest = h.left;
      order.forEach(b => { const c = Math.min(rest, b.cents); if (c > 0) { b.cents -= c; rest -= c; off += c; b.off.push([h.id, c]); } });
    });
    // never more than the deposits account has
    let over = list.reduce((s, b) => s + b.cents, 0) - a.allowed, trimmed = 0;
    for (let i = list.length - 1; i >= 0 && over > 0; i--) { const c = Math.min(over, list[i].cents); list[i].cents -= c; over -= c; trimmed += c; if (!list[i].cents && !list[i].off.length) list[i].dropped = true; }
    const made = list.filter(b => b.cents > 0);
    // lines wholly covered by hand-typed income stay marked, on a line of the same kind, so they are not offered again
    list.filter(b => !b.cents && !b.dropped && made.length).forEach(b => {
      const to = made.find(x => x.k === b.k && x.store === b.store) || made[0];
      to.ids.push(...b.ids); to.sig.push(...b.sig); to.off.push(...b.off);
    });
    const thisMonth = a.today.slice(0, 7), months = new Map();
    const entries = made.map(b => {
      months.set(b.month, (months.get(b.month) || 0) + b.cents);
      const y = +b.month.slice(0, 4), m = +b.month.slice(5, 7);
      const e = {
        date: b.month < thisMonth ? lastDay(y, m) : b.last,
        payee: b.label + (/deposits$/i.test(b.label) ? '' : ' deposits') + ', ' + monthName(b.month),
        memo: b.n + (b.n === 1 ? ' deposit' : ' deposits') + (b.cents < b.sum ? ', part already recorded by hand or not in the deposits account' : ''),
        amount: b.cents / 100, categoryId: b.cat,
        yearInc: { k: b.k, month: b.month, ids: b.ids, sig: b.sig, off: b.off }
      };
      if (b.store) e.store = b.store;
      return e;
    });
    return { entries, total: made.reduce((s, b) => s + b.cents, 0), months: Array.from(months.entries()).sort(), selected, off, trimmed };
  }

  /* After income was recorded from deposits here: what is still waiting, without the lines that are not income (reversals, transfers...).
     -> null when nothing was ever recorded this way (the deposits account's balance says it then), else { cents, ids } */
  function waiting(books) {
    const s = survey(books); if (!s.dep || !s.mine.length) return null;
    const x = context(books, s), ids = [];
    let notIncome = 0;
    s.lines.forEach(t => { if (s.covered.has(t.id)) return; if (classify(t, books, s, x).section === 'not') notIncome += cents(t.amount); else ids.push(t.id); });
    const bal = cents(C().natural(s.dep, C().debits(s.live.concat(books.journals || []))[s.dep.id]));
    return { cents: ids.length ? Math.max(0, bal - notIncome) : 0, ids };
  }
  // years that still have deposits nobody recorded
  function openYears(books) {
    const s = survey(books);
    return Array.from(new Set(s.lines.filter(t => !s.covered.has(t.id)).map(t => +t.date.slice(0, 4)))).sort((a, b) => b - a);
  }

  root.LedgerYearIncome = { parse, choices, period, periodLabel, kindOf, analyse, compute, waiting, openYears, monthName };
})(typeof window !== 'undefined' ? window : globalThis);
