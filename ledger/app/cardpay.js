/* Ledger Desk credit card payments: recognizes them by itself. Plain rules, no AI, nothing sent anywhere. No DOM here.
   Paying a card from the bank moves the person's own money between two of their accounts. It is never income and never an
   expense (the purchases on the card are already the expenses). It lowers the bank balance and the card balance once.

   What it keeps in the books:
     S.cardPayFrom  { cardId: bankId or equityId }  how this card is usually paid (changeable in the card's account window)
     S.cardPayNo    { txnId: 1 }                    never match or file this line by itself again (unmatched or undone)
     S.cardPaySkip  { txnId: 1 }                    "Not sure yet": don't ask about it on top of Transactions
     S.cardPayOther { "bankId|company": accountId }  "it was another Citi card": later payments to that company from that
                    bank that are not on the other cards' statements go there by themselves (changeable in that card's window)
     S.cardPayAsk   { txnId: 1 }                    the tick was taken off: keep asking about this line, never file it by itself
     S.cardPayLast  what it did by itself and has not been looked at yet, for the message and Undo
     t.cardAuto     on a line it matched or filed: { to, how, sure, with, by }. If the category is no longer "to", the person
                    changed it, and the line is left alone. by 'you' = the person had said which card before it was matched.
     account.standIn  'citi' etc: a card made by an answer, whose statement is not in the books yet
     account.otherCo  true: the "Paid for another company" account

   A card's company (Chase, Citi ...) is read from its name, else from the statement file's bank name, else learned from the
   bank lines already matched with it (3 or more that name a company, 80% or more the same one). A bank line that names
   another company is never matched with that card. */
(function (root) {
  'use strict';
  const PAYWORD = /\b(payment|pymt|pmt|paymnt|thank you|autopay(bus)?|auto pay|directpay|epay|e-payment|epayment|online pmt)\b/i;
  const ISSUER = /\b(amex|american express|chase|citi|citibank|citicard|discover|capital one|capitalone|barclay|barclaycard|synchrony|card services|cardmember|credit card|crcard|apple ?card|us bank|wells fargo card|bank of america|boa|bk of amer)\b/i;
  // money that is not a payment: refunds and credits, and a payment that came back
  const NOTPAY_CARD = /\b(refund(ed)?|return(ed)?|revers(ed|al)|bounced|nsf|insufficient|dishono[u]?red|chargeback|dispute|credit adj|adjustment|statement credit|cash ?back|reward(s)?|rebate|fee|interest)\b/i;
  const NOTPAY_BANK = /\b(refund(ed)?|return(ed)?|revers(ed|al)|bounced|nsf|insufficient|dishono[u]?red|loan|mortgage|auto finance|leas(e|ing)|lending)\b/i;
  const RETURNED = /\b(return(ed)?|revers(ed|al)|bounced|nsf|insufficient|dishono[u]?red)\b/i;
  const CARDWORDS = /\b(credit ?card|credit crd|crcard|cardmember|card ?member serv|card services|card (payment|pymt|pmt|autopay|epay)|(payment|pymt|pmt) (to )?(credit )?card|epay.*card)\b/i;
  const ISSUERS = [
    ['amex', /\b(amex|american ?express)\b/i], ['chase', /\bchase\b/i], ['citi', /\b(citi|citibank|citicard|citi ?card)\b/i], ['discover', /\bdiscover\b/i],
    ['capitalone', /\bcapital ?one\b/i], ['barclays', /\bbarclay(s|card)?\b/i], ['synchrony', /\bsynchrony\b/i], ['apple', /\b(apple ?card|gsbank)\b/i],
    ['usbank', /\bus ?bank\b/i], ['wells', /\bwells ?fargo\b/i], ['bofa', /\b(bank ?of ?america|bofa|boa|bk of amer)\b/i]
  ];
  const NAMES = { amex: 'Amex', chase: 'Chase', citi: 'Citi', discover: 'Discover', capitalone: 'Capital One', barclays: 'Barclays', synchrony: 'Synchrony', apple: 'Apple Card', usbank: 'US Bank', wells: 'Wells Fargo', bofa: 'Bank of America' };
  const OTHER_CO = 'Paid for another company';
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
  const saidLast4 = hay => (SAID_LAST4.exec(hay) || [])[1];
  const isOtherCo = a => !!a && a.type === 'asset' && (!!a.otherCo || (a.detail !== 'bank' && a.name === OTHER_CO));
  const drawish = a => a.type === 'equity' && !a.archived && /draw|distribution/i.test(a.name);
  const newId = () => 'cp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const standName = key => NAMES[key] + (/card$/i.test(NAMES[key]) ? '' : ' card') + ' (statement not added yet)';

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
    const shut = t => !!(S.lock && S.lock.through && t.date <= S.lock.through);   // in a locked month: nothing is changed by itself
    const usable = t => !t.ignored && !shut(t) && !t.matchOf && !t.transferWith && !t.personalCard && t.source !== 'opening' && t.source !== 'income' && t.source !== 'qb';
    // dates each account has statement lines for
    let dates = null;
    function lineDates() {
      if (!dates) {
        dates = new Map();
        S.txns.forEach(t => { if (!FROM_STATEMENT.test(t.source || '')) return; let l = dates.get(t.accountId); if (!l) dates.set(t.accountId, l = []); l.push(day(t.date)); });
        dates.forEach(l => l.sort((x, y) => x - y));
      }
      return dates;
    }
    function covers(id, date) {
      const l = lineDates().get(id); if (!l) return false;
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
    // the statement covers the date and the payment is not on it
    const off = (card, t) => covers(card.id, t.date) && !near(card.id, t, 'i');
    // made by an answer, and still without a statement of its own
    const isStandIn = c => !!c.standIn && !lineDates().has(c.id);
    // which card company each card is: its name, the statement file's bank name, else what its matched bank lines say
    let learned = null;
    function learn() {
      learned = new Map();
      const byId = new Map(S.txns.map(t => [t.id, t])), seen = new Map();
      S.txns.forEach(t => {
        const o = t.transferWith && byId.get(t.transferWith); if (!o) return;
        const b = isBank(acc.get(t.accountId)) ? t : o, c = b === t ? o : t;
        if (!isBank(acc.get(b.accountId)) || !isCard(acc.get(c.accountId))) return;
        const key = issuerOf(words(b)); if (!key) return;
        let n = seen.get(c.accountId); if (!n) seen.set(c.accountId, n = {});
        n[key] = (n[key] || 0) + 1;
      });
      seen.forEach((n, id) => {
        const all = Object.values(n).reduce((x, y) => x + y, 0), top = Object.keys(n).sort((x, y) => n[y] - n[x])[0];
        if (n[top] >= 3 && n[top] >= all * 0.8) learned.set(id, top);
      });
    }
    function company(c) {
      const own = issuerOf(c.name) || c.standIn || (/^pdf-/.test(c.ofxId || '') ? issuerOf(c.ofxId.slice(4).replace(/-/g, ' ')) : '');
      if (own) return own;
      if (!learned) learn();
      return learned.get(c.id) || '';
    }
    // the cards a bank line can be for: its own last 4 digits first, then the company it names
    function cardsFor(t) {
      const hay = words(t), said = saidLast4(hay), by4 = said ? cards.filter(c => last4(c) === said) : [];
      if (by4.length) return by4;
      const key = issuerOf(hay);
      return key ? cards.filter(c => company(c) === key) : [];
    }
    // the cards already here that a bank line could be for: the ones of its company, and any whose company nobody knows
    function possible(t) {
      const hay = words(t), said = saidLast4(hay), by4 = said ? cards.filter(c => last4(c) === said) : [];
      if (by4.length) return by4;
      const key = issuerOf(hay), real = cards.filter(c => !isStandIn(c));
      return key ? real.filter(c => company(c) === key).concat(real.filter(c => !company(c))) : real;
    }
    return { acc, cards, banks, uncat, emptyCat, no, wrong, changed, shut, usable, covers, doubt, off, isStandIn, company, cardsFor, possible };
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

  // how well a bank line fits a card: 0 already points at it, 1 names it, 2 card payment or transfer words, 3 a check or bare bank wording; -1 not it
  function fit(b, card, K) {
    if (b.categoryId === card.id) return 0;
    const hay = words(b), said = saidLast4(hay), mine = last4(card), named = issuerOf(hay), issuer = K.company(card);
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
      touch(t, group, kind, bank) {
        if (!before.has(t.id)) before.set(t.id, JSON.stringify(t));
        const was = info.get(t.id) || (S.cardPayLast || { items: {} }).items[t.id];
        info.set(t.id, was && was.k === 'fixed' ? { g: was.g, k: was.k, bank: was.bank } : { g: group, k: kind, bank });   // a corrected pair is undone as one
      },
      drop(id) { before.delete(id); info.delete(id); if (S.cardPayLast) delete S.cardPayLast.items[id]; },
      save(memo, extra) {
        if (!before.size) return;
        const last = S.cardPayLast || (S.cardPayLast = { items: {}, from: {} });
        const now = new Map(S.txns.filter(t => before.has(t.id)).map(t => [t.id, JSON.stringify(t)]));
        before.forEach((b, id) => { const old = last.items[id]; last.items[id] = Object.assign({ b: old ? old.b : b, a: now.get(id) }, info.get(id)); });
        Object.keys(memo || {}).forEach(k => { if (!(k in last.from)) last.from[k] = memo[k]; });
        // what an answer made or remembered, for Undo
        const x = extra || {};
        ['made', 'unhid'].forEach(k => { if ((x[k] || []).length) last[k] = (last[k] || []).concat(x[k]); });
        ['other', 'ask'].forEach(k => Object.keys(x[k] || {}).forEach(n => { const m = last[k] || (last[k] = {}); if (!(n in m)) m[n] = x[k][n]; }));
      }
    };
  }

  // early: the first look. A card whose company is not known yet waits if its possible bank lines name different companies.
  function match(S, K, rec, out, early) {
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
        // filed to a card that had no statement yet: the statement of that company's card can still take it
        if (isCard(toCard) && toCard !== card && !(toCard.standIn && (!K.company(card) || K.company(card) === K.company(toCard)))) return;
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
    // nobody knows the card's company, and the lines that could have paid it name different ones: not a thing to guess
    const mixed = new Set();
    sides.forEach((l, id) => {
      const mine = l.filter(p => p.c.id === id);
      if (!mine.length || K.company(K.acc.get(mine[0].c.accountId)) || mine.some(p => p.tier === 0 || saidLast4(words(p.b)) === last4(K.acc.get(p.c.accountId)) && last4(K.acc.get(p.c.accountId)))) return;
      if (new Set(mine.map(p => issuerOf(words(p.b))).filter(Boolean)).size > 1) mixed.add(id);
    });
    const used = new Set();
    pairs.forEach(p => {
      const { c, b } = p;
      if (mixed.has(c.id)) { if (!early) out.unsure.add(c.id), pairs.forEach(q => { if (q.c === c) out.unsure.add(q.b.id); }); return; }
      if (used.has(c.id) || used.has(b.id) || out.unsure.has(c.id) || out.unsure.has(b.id)) return;
      const mine = sides.get(c.id).filter(q => q === p || !used.has(q.b.id)), theirs = sides.get(b.id).filter(q => q === p || !used.has(q.c.id));
      // past a week, or out of an expense or draw: only when there is exactly one line it can be, on both sides
      if ((p.strict || p.gap > NEAR) && (mine.length > 1 || theirs.length > 1)) return void (out.unsure.add(c.id), out.unsure.add(b.id));
      const tie = q => q !== p && q.tier === p.tier && q.gap === p.gap && q.pref === p.pref;
      if (mine.some(q => tie(q) && q.b.accountId !== b.accountId) || theirs.some(q => tie(q) && q.c.accountId !== c.accountId)) return void (out.unsure.add(c.id), out.unsure.add(b.id));
      const bank = K.acc.get(b.accountId), card = K.acc.get(c.accountId), was = K.wrong(b) ? K.acc.get(b.categoryId) : K.wrong(c) ? K.acc.get(c.categoryId) : null;
      rec.touch(b, b.id, 'matched', bank.id); rec.touch(c, b.id, 'matched', bank.id);
      // had the person said this card before it was matched?
      const byYou = b.categoryId === card.id && (!b.cardAuto || b.cardAuto.how === 'answered' || !!b.cardAuto.by);
      pair(K, b, c, 'Paid from ' + bank.name + ' on ' + usDate(b.date) + ', matched with the card’s ' + usDate(c.date) + '. It is your own money moving to your card, so it is not income or an expense.' + (was ? ' It was under ' + was.name + '.' : ''));
      if (byYou) b.cardAuto.by = 'you';
      used.add(c.id); used.add(b.id); out.matched++;
    });
  }
  // puts a bank line and the card's line together: the bank line is kept, the card's is its hidden other side
  function pair(K, b, c, why) {
    b.categoryId = c.accountId; b.transferWith = c.id; delete b.aiCat;
    b.cardAuto = { to: c.accountId, how: 'matched', with: c.id };
    b.why = why;
    c.categoryId = K.emptyCat(c); delete c.cardAuto; delete c.why; delete c.aiCat; delete c.transferWith;
    c.ignored = true; c.matchOf = b.id;
  }
  // A match the program made with another company's payment, when the right company's line is there too: swapped.
  // The wrong line goes back to a question. Pairs the person made, unmatched or changed are never touched.
  function fix(S, K, rec, out) {
    const byId = new Map(S.txns.map(t => [t.id, t])), banks = new Set(K.banks.map(a => a.id));
    let lines = null;
    S.txns.forEach(keep => {
      const x = keep.cardAuto, other = keep.transferWith && byId.get(keep.transferWith);
      if (!other || other.matchOf !== keep.id || keep.ignored || K.shut(keep) || K.shut(other) || !x || x.how !== 'matched' || x.by || K.changed(keep) || /^You /.test(keep.why || '')) return;
      const wrong = isBank(K.acc.get(keep.accountId)) ? keep : other, c = wrong === keep ? other : keep, card = K.acc.get(c.accountId);
      if (!isBank(K.acc.get(wrong.accountId)) || !isCard(card) || card.archived || K.no[wrong.id] || K.no[c.id]) return;
      const co = K.company(card), named = issuerOf(words(wrong));
      if (!co || !named || named === co || (last4(card) && saidLast4(words(wrong)) === last4(card))) return;
      if (!lines) lines = S.txns.filter(b => banks.has(b.accountId) && b.amount < 0 && issuerOf(words(b)));
      const right = lines.filter(b => {
        if (cents(b) !== cents(c) || !K.usable(b) || K.no[b.id] || K.changed(b) || NOTPAY_BANK.test(words(b)) || issuerOf(words(b)) !== co || fit(b, card, K) < 0) return false;
        const to = K.acc.get(b.categoryId);
        return (K.uncat(b) || b.categoryId === card.id || (to && to.sys === 'deposits') || K.wrong(b)) && Math.abs(day(b.date) - day(c.date)) <= WIDE;
      }).map(b => ({ b, gap: Math.abs(day(b.date) - day(c.date)) })).sort((p, q) => p.gap - q.gap || p.b.date.localeCompare(q.b.date));
      if (!right.length || (right[1] && right[1].gap === right[0].gap && right[1].b.accountId !== right[0].b.accountId)) return;
      const b = right[0].b, bank = K.acc.get(b.accountId);
      [wrong, c, b].forEach(t => rec.touch(t, b.id, 'fixed', bank.id));
      delete wrong.transferWith; delete wrong.matchOf; wrong.ignored = false; delete wrong.cardAuto; delete wrong.why; wrong.categoryId = K.emptyCat(wrong);
      pair(K, b, c, 'Paid from ' + bank.name + ' on ' + usDate(b.date) + ', matched with the card’s ' + usDate(c.date) + '. Before, a ' + NAMES[named] + ' payment was matched with this ' + NAMES[co] + ' card by mistake.');
      out.fixed++;
    });
  }

  function file(S, K, rec, t, toId, why, how, sure) {
    rec.touch(t, t.id, 'filed', isCard(K.acc.get(t.accountId)) ? toId : t.accountId);
    t.categoryId = toId; t.why = why; delete t.aiCat;
    t.cardAuto = { to: toId, how }; if (sure) t.cardAuto.sure = true;
  }

  // Runs the rules on the books. Safe to run any number of times.
  function run(S) {
    const out = { matched: 0, filed: 0, back: 0, fixed: 0, changed: false, hold: new Set(), unsure: new Set() };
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
    // the certain pairs first; what they say about each card's company then settles the rest, whatever order the lines are in
    const first = { matched: 0, unsure: new Set() };
    match(S, K, rec, first, true);
    K = look(S);
    fix(S, K, rec, out);
    K = look(S);
    match(S, K, rec, out);
    out.matched += first.matched;
    K = look(S);
    // an assumption the statements no longer support: back to a question
    S.txns.forEach(t => {
      const x = t.cardAuto;
      if (!x || x.sure || x.how === 'matched' || t.transferWith || t.ignored || K.shut(t) || t.categoryId !== x.to || !K.doubt(x.to, t)) return;
      rec.drop(t.id); t.categoryId = K.emptyCat(t); delete t.cardAuto; delete t.why; out.back++;
    });
    K = look(S);
    S.txns.forEach(t => {
      const kind = waitKind(t, K); if (!kind || t.cardAuto || K.no[t.id] || (S.cardPayAsk || {})[t.id] || out.unsure.has(t.id)) return;
      if (kind === 'bank') {
        const to = K.acc.get((S.cardPayFrom || {})[t.accountId]);
        if (!to || to.archived || !(isBank(to) || to.type === 'equity') || K.doubt(to.id, t)) return;
        file(S, K, rec, t, to.id, isBank(to) ? 'Paid from ' + to.name + ', as you told me before. It will be matched when that bank statement is in.'
          : 'Paid with money from another company or your own money, as you said before. It is recorded as money you put in, not income.', 'remembered');
      } else {
        // "it was another Citi card": the same again for a payment that is not on the other cards' statements
        const key = issuerOf(words(t)), other = key && K.acc.get((S.cardPayOther || {})[t.accountId + '|' + key]), said = saidLast4(words(t));
        if (isCard(other) && !other.archived && !K.doubt(other.id, t) && !(said && K.cards.some(c => c !== other && last4(c) === said)) && K.possible(t).every(c => c === other || K.off(c, t))) {
          file(S, K, rec, t, other.id, 'Paid to your other ' + NAMES[key] + ' card, as you said before. It is not an expense: the purchases on the card already are.', 'remembered');
        } else {
          const hit = K.cardsFor(t);
          if (hit.length !== 1 || K.isStandIn(hit[0]) || K.doubt(hit[0].id, t)) return;
          file(S, K, rec, t, hit[0].id, 'Payment to ' + hit[0].name + ', your only card it can be. It is not an expense: the purchases on the card already are.', 'remembered');
        }
      }
      out.filed++;
    });
    // the generic transfer matching must not guess with these
    S.txns.forEach(t => {
      const a = K.acc.get(t.accountId);
      if (isCard(a) && (isCardPay(t, a) || RETURNED.test(words(t)))) out.hold.add(t.id);
      else if (K.changed(t) || (t.cardAuto && isOtherCo(K.acc.get(t.categoryId)))) out.hold.add(t.id);
    });
    out.unsure.forEach(id => out.hold.add(id));
    rec.save();
    out.changed = out.changed || !!(out.matched || out.filed || out.back || out.fixed);
    return out;
  }

  // ---------------- asking ----------------
  // What the books show about one question's lines. For bank lines: the company the bank named, the cards here it could be,
  // and how many lines those cards' statements cover without showing them.
  function info(K, kind, acct, list) {
    const g = { key: kind + '|' + acct + (kind === 'card' ? '|' + issuerOf(words(list[0])) : ''), kind, acct, ids: [], total: 0, dates: [], covered: new Set() };
    list.forEach(t => {
      g.ids.push(t.id); g.total += cents(t) / 100; g.dates.push(t.date);
      if (kind === 'bank') K.banks.forEach(b => { if (K.covers(b.id, t.date)) g.covered.add(b.id); });
    });
    g.dates.sort(); g.total = Math.round(g.total * 100) / 100; g.covered = Array.from(g.covered);
    if (kind === 'card') {
      g.issuer = issuerOf(words(list[0])); g.issuerName = NAMES[g.issuer] || '';
      const cards = new Set(), off = list.filter(t => { const here = K.possible(t); here.forEach(c => cards.add(c)); return !!g.issuer && here.length > 0 && here.every(c => K.off(c, t)); });
      // the company's own cards first, then the ones whose company nobody knows
      g.cards = Array.from(cards).sort((a, b) => !K.company(a) - !K.company(b)).map(c => c.id);
      g.off = off.length;
    }
    return g;
  }
  // One group for each card (which bank paid it?), and for bank lines one group for each bank and card company (which card?).
  // all: also the ones left with "Not sure yet" (the chat asks those too)
  function groups(S, all) {
    const K = look(S), skip = all ? {} : S.cardPaySkip || {}, map = new Map();
    S.txns.forEach(t => {
      const kind = waitKind(t, K); if (!kind || skip[t.id]) return;
      const key = kind + '|' + t.accountId + (kind === 'card' ? '|' + issuerOf(words(t)) : '');
      let l = map.get(key); if (!l) map.set(key, l = []);
      l.push(t);
    });
    return Array.from(map.values()).map(l => info(K, waitKind(l[0], K), l[0].accountId, l));
  }
  // the same for just these lines; null when none of them is waiting any more
  function describe(S, ids) {
    const K = look(S), set = new Set(ids), l = S.txns.filter(t => set.has(t.id) && waitKind(t, K));
    return l.length ? info(K, waitKind(l[0], K), l[0].accountId, l) : null;
  }
  const many = n => n === 1 ? '1 payment' : n + ' payments';
  function title(S, g) {
    const from = (S.accounts.find(a => a.id === g.acct) || {}).name || '';
    return g.issuer ? many(g.ids.length) + ' to ' + g.issuerName + ' from ' + from : many(g.ids.length) + ' from ' + from + ' to a credit card';
  }
  // "Credit Card •5151 (Chase)": the company is added when the name does not say it
  const cardLabel = (K, c) => c.name + (!issuerOf(c.name) && K.company(c) ? ' (' + NAMES[K.company(c)] + ')' : '');
  const standInFor = (K, key) => K.cards.find(c => c.standIn === key && K.isStandIn(c));
  // why it is asked, from what the books show
  function why(S, g) {
    if (!g.issuer) return 'The bank does not say which card company it was.';
    const K = look(S), name = g.issuerName, cards = g.cards.map(id => K.acc.get(id)), stand = standInFor(K, g.issuer);
    const says = 'The bank says ' + name;
    if (!cards.length) return says + ', but there is no ' + name + ' card with a statement in these books. Whose card was it?';
    const unnamed = cards.every(c => !K.company(c));
    const short = c => (last4(c) ? '•' + last4(c) : '“' + c.name + '”');
    const n = g.ids.length, which = g.off === n ? (n === 1 ? 'this one is not' : 'these are not') : g.off + ' of these ' + n + (g.off === 1 ? ' is not' : ' are not');
    if (unnamed) {
      const intro = says + '. Your card ' + cards.map(short).join(' and ') + (cards.length > 1 ? ' have no company in their names.' : ' has no company in its name.');
      return intro + (g.off ? ' And ' + which + ' on its statement. Did you pay another card?' : ' Was it that card?');
    }
    const own = cards.filter(c => K.company(c)).map(c => cardLabel(K, c));
    if (g.off) return says + ', but ' + which + ' on your ' + own.join(' or ') + ' statement. Did you pay another ' + name + ' card?';
    if (cards.length > 1 || stand) return says + ', and there is more than one card it could be. Which one was paid?';
    return says + '. The ' + own[0] + ' statement in these books does not settle it. Was it that card?';
  }
  // the buttons for a question about bank lines, the most fitting first: [{ id, label }] and a warning line, if one is needed
  function choices(S, g) {
    const K = look(S), cards = g.cards.map(id => K.acc.get(id));
    const draw = S.accounts.find(drawish), personal = { id: draw ? draw.id : 'draw', label: 'A personal card (owner’s draw)' };
    const company = { id: 'company', label: 'Another company’s card' };
    if (!g.issuer) return { list: cards.concat(K.cards.filter(c => K.isStandIn(c))).map(c => ({ id: c.id, label: cardLabel(K, c) })).concat(personal, company), warn: '' };
    const stand = standInFor(K, g.issuer), name = g.issuerName, mine = cards.some(c => K.company(c));
    const another = { id: 'newcard', label: (mine ? 'Another ' + name + ' card' : (/^[AEIOU]/.test(name) ? 'An ' : 'A ') + name + ' card') + ' for this business (' + (stand ? 'statement not added yet)' : 'not in these books yet)') };
    const known = cards.map(c => ({ id: c.id, label: cardLabel(K, c) + (g.off ? ' anyway' : '') }));
    if (g.off) return { list: [another, personal, company].concat(known), warn: cards.map(c => cardLabel(K, c)).join(' or ') + ' would then show more paid than its statement does.' };
    return { list: mine || known.length ? known.concat(another, personal, company) : [another, personal, company], warn: '' };
  }
  // the account(s) that can stand for "another company's bank account or my own money". One = use it, several = ask.
  function ownerAccounts(S) {
    const eq = S.accounts.filter(a => a.type === 'equity' && !a.archived && !a.sys && !/draw|distribution|retained/i.test(a.name));
    const put = eq.filter(a => /contribut|invest|paid.?in|put in|capital/i.test(a.name));
    if (put.length) return put;
    const own = eq.filter(a => /owner|member|partner|shareholder/i.test(a.name));
    return own.length ? own : eq;
  }
  // The person's answer. Card payments: toId is a bank or an owner's money account. Bank lines: toId is a card, an owner's
  // money account, the "Paid for another company" account, or 'newcard' / 'draw' / 'company' (made here if not there yet).
  // leftOut: lines of the same question whose tick was taken off. They stay a question.
  function answer(S, ids, toId, opts) {
    const K = look(S), rec = recorder(S), memo = {}, made = [], unhid = [], other = {}, ask = {};
    const set = new Set(ids);
    let lines = S.txns.filter(t => set.has(t.id) && K.uncat(t) && !t.ignored && !t.matchOf && !t.transferWith && t.accountId !== toId);
    const add = a => { S.accounts.push(a); made.push(a.id); return a; };
    const reuse = a => { if (a.archived) { a.archived = false; unhid.push(a.id); } return a; };
    let to = K.acc.get(toId);
    if (toId === 'newcard' || toId === 'draw' || toId === 'company') {
      lines = lines.filter(t => isBank(K.acc.get(t.accountId)));
      if (toId === 'newcard') {
        const key = lines.length ? issuerOf(words(lines[0])) : '';
        lines = lines.filter(t => key && issuerOf(words(t)) === key);
        if (lines.length) {
          const have = S.accounts.find(a => isCard(a) && a.standIn === key) || S.accounts.find(a => isCard(a) && a.name === standName(key));
          to = have ? reuse(have) : add({ id: newId(), name: standName(key), type: 'liability', detail: 'credit', sys: '', standIn: key });
        }
      } else if (lines.length && toId === 'draw') {
        to = S.accounts.find(drawish) || add({ id: newId(), name: "Owner's Draw", type: 'equity', detail: 'other', sys: '' });
      } else if (lines.length) {
        const have = S.accounts.find(isOtherCo);
        to = have ? reuse(have) : add({ id: newId(), name: OTHER_CO, type: 'asset', detail: 'other', sys: '', otherCo: true });
      }
    }
    let n = 0; if (!to) return { n, matched: 0, to: '', name: '' };
    const no = S.cardPayNo || {}, skip = S.cardPaySkip || {}, asked = S.cardPayAsk || {};
    lines.forEach(t => {
      const onCard = isCard(K.acc.get(t.accountId)), key = onCard ? '' : issuerOf(words(t));
      // kept before anything changes: was this line singled out, and was it one the other cards' statements do not show?
      const single = !!asked[t.id], here = key ? K.possible(t).filter(c => c.id !== to.id) : [], notThere = here.length > 0 && here.every(c => K.off(c, t));
      delete no[t.id]; delete skip[t.id];
      if (onCard && (isBank(to) || to.type === 'equity')) {
        const sure = !isBank(to) || K.doubt(to.id, t);
        file(S, K, rec, t, to.id, isBank(to) ? 'Paid from ' + to.name + ', as you said. Your own money moving to your card: not income or an expense.'
          : 'Paid with money from another company or your own money, as you said. It is recorded as money you put in, not income.', 'answered', sure);
        if (!(t.accountId in memo)) memo[t.accountId] = (S.cardPayFrom || {})[t.accountId] || null;
        (S.cardPayFrom || (S.cardPayFrom = {}))[t.accountId] = to.id;
        // the bank line of the same amount may be matched again
        S.txns.forEach(b => { if (b.accountId === to.id && no[b.id] && cents(b) === cents(t) && Math.abs(day(b.date) - day(t.date)) <= WIDE) delete no[b.id]; });
      } else if (!onCard && isCard(to)) {
        file(S, K, rec, t, to.id, to.standIn && K.isStandIn(to) || made.indexOf(to.id) >= 0 ? 'Payment to another ' + NAMES[to.standIn] + ' card, as you said. Its statement is not in these books yet. It is not an expense.'
          : 'Payment to ' + to.name + ', as you said. It is not an expense: the purchases on the card already are.', 'answered', K.doubt(to.id, t));
      } else if (!onCard && to.type === 'equity') {
        file(S, K, rec, t, to.id, 'Payment to a personal card, as you said. It is money you took out, not an expense.', 'answered', true);
        t.personalCard = true;
      } else if (!onCard && isOtherCo(to)) {
        file(S, K, rec, t, to.id, 'Payment on another company’s card, as you said. That company owes it back: it is not income or an expense.', 'answered', true);
      } else return;
      if (single) { ask[t.id] = 1; delete asked[t.id]; }
      if (key) {
        const k = t.accountId + '|' + key, was = (S.cardPayOther || {})[k];
        if (isCard(to) && to.standIn === key) { if (was !== to.id) { if (!(k in other)) other[k] = was || null; (S.cardPayOther || (S.cardPayOther = {}))[k] = to.id; } }
        // now it went somewhere else: no longer certain where such payments go
        else if (was && was !== to.id && notThere && !single) { if (!(k in other)) other[k] = was; delete S.cardPayOther[k]; }
      }
      n++;
    });
    if (n) ((opts || {}).leftOut || []).forEach(id => {
      if (set.has(id) || !S.txns.some(t => t.id === id && K.uncat(t)) || (S.cardPayAsk || {})[id]) return;
      (S.cardPayAsk || (S.cardPayAsk = {}))[id] = 1; ask[id] = 0;
    });
    rec.save(memo, { made, unhid, other, ask });
    const r = run(S);
    return { n, matched: r.matched, to: to.id, name: to.name };
  }

  // ---------------- what it did by itself ----------------
  function message(S) {
    const last = S.cardPayLast; if (!last) return '';
    const live = new Set(S.txns.map(t => t.id));
    const name = id => { const a = S.accounts.find(x => x.id === id); return a && a.type !== 'equity' ? a.name : 'your own or another company’s money'; };
    const part = kind => {
      const list = Object.entries(last.items).filter(([id, x]) => x.k === kind && live.has(id)).map(x => x[1]);
      const banks = Array.from(new Set(list.map(x => x.bank)));
      return { n: new Set(list.map(x => x.g)).size, from: banks.length === 1 ? name(banks[0]) : banks.length + ' bank accounts' };
    };
    const m = part('matched'), f = part('filed'), s = n => n === 1 ? '' : 's';
    const x = part('fixed');
    return [x.n ? 'Put right ' + x.n + ' card payment' + s(x.n) + ' that had been matched with the wrong bank line' : '',
      m.n ? 'Matched ' + m.n + ' card payment' + s(m.n) + ' with ' + m.from : '',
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
    Object.entries(last.other || {}).forEach(([k, was]) => { if (was) (S.cardPayOther || (S.cardPayOther = {}))[k] = was; else if (S.cardPayOther) delete S.cardPayOther[k]; });
    Object.entries(last.ask || {}).forEach(([id, was]) => { if (was) (S.cardPayAsk || (S.cardPayAsk = {}))[id] = 1; else if (S.cardPayAsk) delete S.cardPayAsk[id]; });
    // an account the answer made goes again, unless something is in it now
    const made = new Set((last.made || []).filter(id => !S.txns.some(t => t.accountId === id || t.categoryId === id) && !(S.rules || []).some(r => r.categoryId === id)));
    if (made.size) S.accounts = S.accounts.filter(a => !made.has(a.id));
    (last.unhid || []).forEach(id => { const a = S.accounts.find(x => x.id === id); if (a) a.archived = true; });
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

  const companyOf = (S, card) => look(S).company(card);
  root.LedgerCardPay = { isCard, isBank, isCardPay, issuerOf, companyOf, waiting, waiter, run, groups, describe, title, why, choices, ownerAccounts, answer, message, undo, leave, paidFrom };
})(typeof window !== 'undefined' ? window : globalThis);
