/* Ledger Desk credit card payments: recognizes them by itself. Plain rules, no AI, nothing sent anywhere. No DOM here.
   Paying a card from the bank moves the person's own money between two of their accounts. It is never income and never an
   expense (the purchases on the card are already the expenses). It lowers the bank balance and the card balance once.

   What it keeps in the books:
     S.cardPayFrom  { cardId: bankId or equityId }  how this card is usually paid (changeable in the card's account window)
     S.cardPayNo    { txnId: 1 }                    never match or file this line by itself again (unmatched or undone)
     S.cardPaySkip  { txnId: 1 }                    "Not sure yet": don't ask about it on top of Transactions
     S.cardPayLast  what it did by itself and has not been looked at yet, for the message and Undo
     t.cardAuto     on a line it matched or filed: { to, how, sure, with }. If the category is no longer "to", the person
                    changed it, and the line is left alone. */
(function (root) {
  'use strict';
  const PAYWORD = /\b(payment|pymt|pmt|paymnt|thank you|autopay|auto pay|directpay|epay|e-payment|epayment|online pmt)\b/i;
  const ISSUER = /\b(amex|american express|chase|citi|citibank|citicard|discover|capital one|capitalone|barclay|barclaycard|synchrony|card services|cardmember|credit card|crcard|apple ?card|us bank|wells fargo card|bank of america|boa|bk of amer)\b/i;
  // money that is not a payment: refunds and credits, and a payment that came back
  const NOTPAY_CARD = /\b(refund(ed)?|return(ed)?|revers(ed|al)|bounced|nsf|insufficient|dishono[u]?red|chargeback|dispute|credit adj|adjustment|statement credit|cash ?back|reward(s)?|rebate|fee|interest)\b/i;
  const NOTPAY_BANK = /\b(refund(ed)?|return(ed)?|revers(ed|al)|bounced|nsf|insufficient|dishono[u]?red|loan|mortgage|auto finance|leas(e|ing)|lending)\b/i;
  const RETURNED = /\b(return(ed)?|revers(ed|al)|bounced|nsf|insufficient|dishono[u]?red)\b/i;
  const CARDWORDS = /\b(credit ?card|credit crd|crcard|cardmember|card ?member serv|card services|card (payment|pymt|pmt|autopay|epay)|(payment|pymt|pmt) (to )?(credit )?card|epay.*card)\b/i;
  const ISSUERS = [
    ['amex', /\b(amex|american ?express)\b/i], ['chase', /\bchase\b/i], ['citi', /\b(citi|citibank|citicard|citi ?card)\b/i], ['discover', /\bdiscover\b/i],
    ['capitalone', /\bcapital ?one\b/i], ['barclays', /\bbarclay(s|card)?\b/i], ['synchrony', /\bsynchrony\b/i], ['apple', /\b(apple ?card|gsbank)\b/i],
    ['usbank', /\bus ?bank\b/i], ['wells', /\bwells ?fargo\b/i], ['bofa', /\b(bank of america|bofa|boa|bk of amer)\b/i]
  ];
  const SAID_LAST4 = /(?:x+|\*+|•+|\bending(?: in)? |\bcard )[\s#-]*\d?(\d{4})(?!\d)/i;
  const FROM_STATEMENT = /^(qbo|pdf|csv|qb)?$/;
  const NEAR = 7, WIDE = 12, DOUBT = 20;

  const issuerOf = s => { const hit = ISSUERS.find(x => x[1].test(s)); return hit ? hit[0] : ''; };
  const words = t => (t.payee || '') + ' ' + (t.memo || '') + (t.origPayee && t.origPayee !== t.payee ? ' ' + t.origPayee : '');
  const isCard = a => !!a && a.type === 'liability' && a.detail === 'credit';
  const isBank = a => !!a && a.type === 'asset' && a.detail === 'bank';
  const last4 = a => { const m = /(\d{4})\D*$/.exec(a.name || '') || /(\d{4})$/.exec(String(a.ofxId || '')); return m ? m[1] : ''; };
  const day = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
  const cents = t => Math.round(Math.abs(t.amount) * 100);
  const usDate = s => s.slice(5, 7) + '/' + s.slice(8, 10) + '/' + s.slice(0, 4);

  // a = the account the line is on
  function isCardPay(t, a) {
    const hay = words(t);
    if (isCard(a)) return t.amount > 0 && PAYWORD.test(hay) && !NOTPAY_CARD.test(hay);
    if (isBank(a)) return t.amount < 0 && ISSUER.test(hay) && PAYWORD.test(hay) && !NOTPAY_BANK.test(hay);
    return false;
  }

  // ---------------- one look at the books, indexed once ----------------
  function look(S) {
    const acc = new Map(S.accounts.map(a => [a.id, a]));
    const cards = S.accounts.filter(a => isCard(a) && !a.archived), banks = S.accounts.filter(a => isBank(a) && !a.archived);
    const uncat = t => { const c = acc.get(t.categoryId); return !c || c.sys === 'uncatIn' || c.sys === 'uncatOut'; };
    const sys = k => (S.accounts.find(a => a.sys === k) || {}).id;
    const emptyCat = t => { const a = acc.get(t.accountId); return a && a.type === 'asset' && t.amount > 0 ? sys('deposits') : sys(t.amount < 0 ? 'uncatOut' : 'uncatIn'); };
    const no = S.cardPayNo || {};
    // filed under an income, expense or owner's money account
    const wrong = t => { if (uncat(t)) return false; const c = acc.get(t.categoryId); return !!c && !c.sys && (c.type === 'income' || c.type === 'expense' || c.type === 'equity'); };
    const changed = t => !!t.cardAuto && t.categoryId !== t.cardAuto.to;
    const usable = t => !t.ignored && !t.matchOf && !t.transferWith && !t.personalCard && t.source !== 'opening' && t.source !== 'income' && t.source !== 'qb';
    // dates each account has statement lines for
    let dates = null;
    function covers(id, date) {
      if (!dates) {
        dates = new Map();
        S.txns.forEach(t => { if (!FROM_STATEMENT.test(t.source || '')) return; let l = dates.get(t.accountId); if (!l) dates.set(t.accountId, l = []); l.push(day(t.date)); });
        dates.forEach(l => l.sort((x, y) => x - y));
      }
      const l = dates.get(id); if (!l) return false;
      const d = day(date); let lo = 0, hi = l.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (l[m] < d) lo = m + 1; else hi = m; }
      return lo < l.length && (l[lo] === d || (lo > 0 && l[lo] - l[lo - 1] <= DOUBT));
    }
    // unmatched lines by account, amount and direction (to see whether the other side might already be there)
    let open = null;
    function near(id, t, sign) {
      if (!open) {
        open = new Map();
        S.txns.forEach(x => { if (x.ignored || x.matchOf || x.transferWith || x.source === 'opening' || x.source === 'income') return; const k = x.accountId + '|' + cents(x) + '|' + (x.amount < 0 ? 'o' : 'i'); let l = open.get(k); if (!l) open.set(k, l = []); l.push(x); });
      }
      return (open.get(id + '|' + cents(t) + '|' + sign) || []).some(x => Math.abs(day(x.date) - day(t.date)) <= DOUBT && !(x.cardAuto && x.cardAuto.how === 'matched'));
    }
    // should we not assume that t was paid from / to account id? Its statement covers the date, or a line of that amount is sitting there
    const doubt = (id, t) => { const other = acc.get(id); if (!isBank(other) && !isCard(other)) return false; return covers(id, t.date) || near(id, t, isBank(other) ? 'o' : 'i'); };
    return { acc, cards, banks, uncat, emptyCat, no, wrong, changed, usable, covers, doubt };
  }

  // 'bank' = a payment on a card, waiting to know which bank paid it; 'card' = money from a bank, waiting to know which card
  function waitKind(t, K) {
    if (!K.uncat(t) || !K.usable(t)) return '';
    const a = K.acc.get(t.accountId);
    if (!a || a.archived || !isCardPay(t, a)) return '';
    return isCard(a) ? 'bank' : K.cards.length ? 'card' : '';
  }
  const waiter = S => { const K = look(S); return t => waitKind(t, K); };
  const waiting = (t, S) => waiter(S)(t);

  // the cards a bank line can be for: its own last 4 digits first, then the issuer it names
  function cardsFor(t, cards) {
    const hay = words(t), said = (SAID_LAST4.exec(hay) || [])[1], by4 = said ? cards.filter(c => last4(c) === said) : [];
    if (by4.length) return by4;
    const key = issuerOf(hay);
    return key ? cards.filter(c => issuerOf(c.name) === key) : [];
  }
  // how well a bank line fits a card: 0 already points at it, 1 names it, 2 card payment or transfer words, 3 a check or bare bank wording; -1 not it
  function fit(b, card, K) {
    if (b.categoryId === card.id) return 0;
    const hay = words(b), said = (SAID_LAST4.exec(hay) || [])[1], mine = last4(card), named = issuerOf(hay), issuer = issuerOf(card.name);
    if (said && said === mine) return 1;
    if (said && K.cards.some(c => c !== card && last4(c) === said)) return -1;
    if (named && issuer && named !== issuer) return -1;
    if (named && named === issuer) return 1;
    if (CARDWORDS.test(hay)) return 2;
    const M = root.LedgerMerchants, C = root.LedgerCore;
    if (M && M.looksLikeTransfer(b.payee, b.memo)) return 2;
    if (C && C.isBankWording(b.payee)) return 3;
    return -1;
  }

  // ---------------- match, file, take back ----------------
  function recorder(S) {
    const before = new Map(), info = new Map();
    return {
      touch(t, group, kind, bank) { if (!before.has(t.id)) before.set(t.id, JSON.stringify(t)); info.set(t.id, { g: group, k: kind, bank }); },
      drop(id) { before.delete(id); info.delete(id); if (S.cardPayLast) delete S.cardPayLast.items[id]; },
      save(memo) {
        if (!before.size) return;
        const last = S.cardPayLast || (S.cardPayLast = { items: {}, from: {} });
        const now = new Map(S.txns.filter(t => before.has(t.id)).map(t => [t.id, JSON.stringify(t)]));
        before.forEach((b, id) => { const old = last.items[id]; last.items[id] = Object.assign({ b: old ? old.b : b, a: now.get(id) }, info.get(id)); });
        Object.keys(memo || {}).forEach(k => { if (!(k in last.from)) last.from[k] = memo[k]; });
      }
    };
  }

  function match(S, K, rec, out) {
    const banks = new Set(K.banks.map(a => a.id)), bankLines = new Map();
    S.txns.forEach(b => {
      if (!banks.has(b.accountId) || !(b.amount < 0) || !K.usable(b) || K.no[b.id] || K.changed(b) || NOTPAY_BANK.test(words(b))) return;
      const c = K.acc.get(b.categoryId);
      if (!(K.uncat(b) || (c && c.sys === 'deposits') || isCard(c) || K.wrong(b))) return;
      let l = bankLines.get(cents(b)); if (!l) bankLines.set(cents(b), l = []); l.push(b);
    });
    const pairs = [];
    S.txns.forEach(c => {
      const card = K.acc.get(c.accountId);
      if (!isCard(card) || card.archived || !(c.amount > 0) || !K.usable(c) || K.no[c.id] || K.changed(c) || !isCardPay(c, card)) return;
      const to = K.acc.get(c.categoryId), auto = c.cardAuto;
      let only = '', filed = false;
      if (K.uncat(c)) {} else if (isBank(to)) only = !auto || auto.how === 'answered' ? to.id : '';
      else if (auto) { if (auto.how !== 'remembered' || !K.wrong(c)) return; }   // "my own money" given by the person stays
      else if (K.wrong(c)) filed = true;
      else return;
      (bankLines.get(cents(c)) || []).forEach(b => {
        if (only && b.accountId !== only) return;
        const toCard = K.acc.get(b.categoryId);
        if (isCard(toCard) && toCard !== card) return;
        const tier = fit(b, card, K); if (tier < 0) return;
        const hay = words(b), says = tier <= 1 || CARDWORDS.test(hay);
        const strict = filed || K.wrong(b);
        if (strict && !(says || (filed && !K.wrong(b) && tier <= 2))) return;   // out of an expense or draw only when the words say so
        const gap = Math.abs(day(c.date) - day(b.date));
        if (gap > WIDE || (gap > NEAR && !says)) return;
        pairs.push({ c, b, tier, gap, strict, pref: c.categoryId === b.accountId ? 0 : 1 });
      });
    });
    const sides = new Map();
    pairs.forEach(p => [p.c.id, p.b.id].forEach(id => { let l = sides.get(id); if (!l) sides.set(id, l = []); l.push(p); }));
    pairs.sort((x, y) => x.tier - y.tier || x.gap - y.gap || x.pref - y.pref || x.c.date.localeCompare(y.c.date) || x.b.date.localeCompare(y.b.date));
    const used = new Set();
    pairs.forEach(p => {
      const { c, b } = p;
      if (used.has(c.id) || used.has(b.id) || out.unsure.has(c.id) || out.unsure.has(b.id)) return;
      const mine = sides.get(c.id).filter(q => q === p || !used.has(q.b.id)), theirs = sides.get(b.id).filter(q => q === p || !used.has(q.c.id));
      // past a week, or out of an expense or draw: only when there is exactly one line it can be, on both sides
      if ((p.strict || p.gap > NEAR) && (mine.length > 1 || theirs.length > 1)) return void (out.unsure.add(c.id), out.unsure.add(b.id));
      const tie = q => q !== p && q.tier === p.tier && q.gap === p.gap && q.pref === p.pref;
      if (mine.some(q => tie(q) && q.b.accountId !== b.accountId) || theirs.some(q => tie(q) && q.c.accountId !== c.accountId)) return void (out.unsure.add(c.id), out.unsure.add(b.id));
      const bank = K.acc.get(b.accountId), card = K.acc.get(c.accountId), was = K.wrong(b) ? K.acc.get(b.categoryId) : K.wrong(c) ? K.acc.get(c.categoryId) : null;
      rec.touch(b, b.id, 'matched', bank.id); rec.touch(c, b.id, 'matched', bank.id);
      b.categoryId = card.id; b.transferWith = c.id; delete b.aiCat;
      b.cardAuto = { to: card.id, how: 'matched', with: c.id };
      b.why = 'Card payment matched: the money that left ' + bank.name + ' on ' + usDate(b.date) + ' paid ' + card.name + ' on ' + usDate(c.date) + '. It is your own money moving to your card, so it is not income or an expense.' + (was ? ' It was under ' + was.name + '.' : '');
      c.categoryId = K.emptyCat(c); delete c.cardAuto; delete c.why; delete c.aiCat;
      c.ignored = true; c.matchOf = b.id;
      used.add(c.id); used.add(b.id); out.matched++;
    });
  }

  function file(S, K, rec, t, toId, why, how, sure) {
    rec.touch(t, t.id, 'filed', isCard(K.acc.get(t.accountId)) ? toId : t.accountId);
    t.categoryId = toId; t.why = why; delete t.aiCat;
    t.cardAuto = { to: toId, how }; if (sure) t.cardAuto.sure = true;
  }

  // Runs the rules on the books. Safe to run any number of times.
  function run(S) {
    const out = { matched: 0, filed: 0, back: 0, changed: false, hold: new Set(), unsure: new Set() };
    Object.keys(S.cardPayNo || {}).forEach(id => out.hold.add(id));
    if (!S.accounts.some(isCard)) return out;
    let K = look(S);
    // matches made before this file existed: note them, so a category the person changes later is respected
    const byId = new Map(S.txns.map(t => [t.id, t]));
    S.txns.forEach(t => {
      if (!t.transferWith || t.cardAuto) return;
      const o = byId.get(t.transferWith); if (!o) return;
      const a = K.acc.get(t.accountId), b = K.acc.get(o.accountId);
      if ((isBank(a) && isCard(b)) || (isCard(a) && isBank(b))) { t.cardAuto = { to: o.accountId, how: 'matched', with: o.id }; out.changed = true; }
    });
    const rec = recorder(S);
    match(S, K, rec, out);
    K = look(S);
    // an assumption the statements no longer support: back to a question
    S.txns.forEach(t => {
      const x = t.cardAuto;
      if (!x || x.sure || x.how === 'matched' || t.transferWith || t.ignored || t.categoryId !== x.to || !K.doubt(x.to, t)) return;
      rec.drop(t.id); t.categoryId = K.emptyCat(t); delete t.cardAuto; delete t.why; out.back++;
    });
    K = look(S);
    S.txns.forEach(t => {
      const kind = waitKind(t, K); if (!kind || t.cardAuto || K.no[t.id] || out.unsure.has(t.id)) return;
      if (kind === 'bank') {
        const to = K.acc.get((S.cardPayFrom || {})[t.accountId]);
        if (!to || to.archived || !(isBank(to) || to.type === 'equity') || K.doubt(to.id, t)) return;
        file(S, K, rec, t, to.id, isBank(to) ? 'Paid from ' + to.name + ', the account you told me before. Its statement for this date is not in yet; the two will be matched when it is.'
          : 'Paid with money from another company or your own money, as you said before. It is recorded as money you put in, not income.', 'remembered');
      } else {
        const hit = cardsFor(t, K.cards);
        if (hit.length !== 1 || K.doubt(hit[0].id, t)) return;
        file(S, K, rec, t, hit[0].id, 'Payment to ' + hit[0].name + ', your only card it can be. It is not an expense: the purchases on the card already are.', 'remembered');
      }
      out.filed++;
    });
    // the generic transfer matching must not guess with these
    S.txns.forEach(t => {
      const a = K.acc.get(t.accountId);
      if (isCard(a) && (isCardPay(t, a) || RETURNED.test(words(t)))) out.hold.add(t.id);
      else if (K.changed(t)) out.hold.add(t.id);
    });
    out.unsure.forEach(id => out.hold.add(id));
    rec.save();
    out.changed = out.changed || !!(out.matched || out.filed || out.back);
    return out;
  }

  // ---------------- asking ----------------
  // One group for each card (which bank paid it?), and for bank lines one group for each bank and card company (which card?)
  function groups(S) {
    const K = look(S), skip = S.cardPaySkip || {}, map = new Map();
    S.txns.forEach(t => {
      const kind = waitKind(t, K); if (!kind || skip[t.id]) return;
      const key = kind + '|' + t.accountId + (kind === 'card' ? '|' + issuerOf(words(t)) : '');
      let g = map.get(key); if (!g) map.set(key, g = { key, kind, acct: t.accountId, ids: [], total: 0, dates: [], covered: new Set() });
      g.ids.push(t.id); g.total += cents(t) / 100; g.dates.push(t.date);
      if (kind === 'bank') K.banks.forEach(b => { if (K.covers(b.id, t.date)) g.covered.add(b.id); });
    });
    return Array.from(map.values()).map(g => (g.dates.sort(), g.total = Math.round(g.total * 100) / 100, g.covered = Array.from(g.covered), g));
  }
  // the account(s) that can stand for "another company's bank account or my own money". One = use it, several = ask.
  function ownerAccounts(S) {
    const eq = S.accounts.filter(a => a.type === 'equity' && !a.archived && !a.sys && !/draw|distribution|retained/i.test(a.name));
    const put = eq.filter(a => /contribut|invest|paid.?in|put in|capital/i.test(a.name));
    if (put.length) return put;
    const own = eq.filter(a => /owner|member|partner|shareholder/i.test(a.name));
    return own.length ? own : eq;
  }
  // The person's answer. Card payments: toId is a bank or an owner's money account. Bank lines: toId is a card, or draw (a personal card).
  function answer(S, ids, toId) {
    const K = look(S), to = K.acc.get(toId), rec = recorder(S), memo = {};
    let n = 0; if (!to) return { n, matched: 0 };
    const no = S.cardPayNo || {}, skip = S.cardPaySkip || {}, set = new Set(ids);
    S.txns.forEach(t => {
      if (!set.has(t.id) || !K.uncat(t) || t.ignored || t.matchOf || t.transferWith || t.accountId === toId) return;
      const onCard = isCard(K.acc.get(t.accountId));
      delete no[t.id]; delete skip[t.id];
      if (onCard && (isBank(to) || to.type === 'equity')) {
        const sure = !isBank(to) || K.doubt(to.id, t);
        file(S, K, rec, t, toId, isBank(to) ? 'Paid from ' + to.name + ', as you said. It is your own money moving to your card, not income or an expense.'
          : 'Paid with money from another company or your own money, as you said. It is recorded as money you put in, not income.', 'answered', sure);
        if (!(t.accountId in memo)) memo[t.accountId] = (S.cardPayFrom || {})[t.accountId] || null;
        (S.cardPayFrom || (S.cardPayFrom = {}))[t.accountId] = toId;
        // the bank line of the same amount may be matched again
        S.txns.forEach(b => { if (b.accountId === toId && no[b.id] && cents(b) === cents(t) && Math.abs(day(b.date) - day(t.date)) <= WIDE) delete no[b.id]; });
      } else if (!onCard && isCard(to)) {
        file(S, K, rec, t, toId, 'Payment to ' + to.name + ', as you said. It is not an expense: the purchases on the card already are.', 'answered', K.doubt(to.id, t));
      } else if (!onCard && to.type === 'equity') {
        file(S, K, rec, t, toId, 'Payment to a personal card, as you said. It is money you took out, not an expense.', 'answered', true);
        t.personalCard = true;
      } else return;
      n++;
    });
    rec.save(memo);
    const r = run(S);
    return { n, matched: r.matched };
  }

  // ---------------- what it did by itself ----------------
  function message(S) {
    const last = S.cardPayLast; if (!last) return '';
    const live = new Set(S.txns.map(t => t.id)), name = id => (S.accounts.find(a => a.id === id) || {}).name || 'your own money';
    const part = kind => {
      const list = Object.entries(last.items).filter(([id, x]) => x.k === kind && live.has(id)).map(x => x[1]);
      const banks = Array.from(new Set(list.map(x => x.bank)));
      return { n: new Set(list.map(x => x.g)).size, from: banks.length === 1 ? name(banks[0]) : banks.length + ' bank accounts' };
    };
    const m = part('matched'), f = part('filed'), s = n => n === 1 ? '' : 's';
    return [m.n ? 'Matched ' + m.n + ' card payment' + s(m.n) + ' with ' + m.from : '',
      f.n ? (m.n ? 'filed ' + f.n + ' more' : 'Filed ' + f.n + ' card payment' + s(f.n)) + ' as paid from ' + f.from : ''].filter(Boolean).join(' · ');
  }
  // Puts everything back exactly as it was. A line changed since then is left as it is. Returns how many lines went back.
  function undo(S) {
    const last = S.cardPayLast; if (!last) return 0;
    const byId = new Map(S.txns.map(t => [t.id, t])), grouped = new Map();
    Object.entries(last.items).forEach(([id, x]) => { let l = grouped.get(x.g); if (!l) grouped.set(x.g, l = []); l.push([byId.get(id), x]); });
    const no = S.cardPayNo || (S.cardPayNo = {}); let n = 0;
    grouped.forEach(list => {
      if (!list.every(([t, x]) => t && JSON.stringify(t) === x.a)) return;
      list.forEach(([t, x]) => { Object.keys(t).forEach(k => delete t[k]); Object.assign(t, JSON.parse(x.b)); no[t.id] = 1; n++; });
    });
    Object.entries(last.from || {}).forEach(([card, was]) => { if (was) S.cardPayFrom[card] = was; else delete S.cardPayFrom[card]; });
    delete S.cardPayLast;
    return n;
  }
  // the person unmatched these: never put them together again by itself
  function leave(S, ids) {
    const no = S.cardPayNo || (S.cardPayNo = {});
    ids.forEach(id => { no[id] = 1; if (S.cardPayLast) delete S.cardPayLast.items[id]; });
  }
  // "Paid from <bank>" for a line that is a card payment, else ''
  function paidFrom(t, S) {
    const a = S.accounts.find(x => x.id === t.accountId), c = S.accounts.find(x => x.id === t.categoryId);
    if (t.ignored || !a || !c) return '';
    if (isCard(a) && isBank(c)) return c.name;
    if (isCard(a) && c.type === 'equity' && t.cardAuto && t.cardAuto.to === c.id) return 'your own or another company’s money';
    if (isBank(a) && isCard(c) && (t.transferWith || t.cardAuto || isCardPay(t, a))) return a.name;
    return '';
  }

  root.LedgerCardPay = { isCard, isBank, isCardPay, issuerOf, waiting, waiter, run, groups, ownerAccounts, answer, message, undo, leave, paidFrom };
})(typeof window !== 'undefined' ? window : globalThis);
