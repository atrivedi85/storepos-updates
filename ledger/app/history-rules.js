/* Ledger Desk: what changed between two states of the books, and what a locked month protects (Dec 25 2026). Pure, no page needed.
   app.js save() compares the books with how they were saved last: the list goes into the change history (locked in the browser),
   and a change to money dated in a locked month is refused there. Every screen saves through save(), so none can go around it. */
(function (root) {
  'use strict';
  const cents = v => Math.round((Number(v) || 0) * 100);
  const MAX_ITEMS = 60;
  const str = v => (v == null ? '' : String(v));
  // kept per line: only what a person can change or what moves money
  const txn = t => [t.date, str(t.payee), str(t.memo), cents(t.amount), str(t.accountId), str(t.categoryId), str(t.store), t.ignored ? 1 : 0, str(t.checkNum), (t.att || []).length];
  const T = { date: 0, payee: 1, memo: 2, amount: 3, account: 4, category: 5, store: 6, off: 7, check: 8, photos: 9 };
  const line = j => (j.lines || []).map(l => l.accountId + ':' + l.cents).join('|');
  const recSig = r => [r.acct, r.end, r.bal].join('|');
  const DOCS = [['contacts', 'contact'], ['items', 'item'], ['documents', 'document']];
  const docName = d => str(d.number || d.name || d.title);

  function snap(S) {
    const map = (list, f) => new Map((list || []).map(x => [x.id, f(x)]));
    const b = S.business || {};
    return {
      co: str(S.company), lock: (S.lock && S.lock.through) || '',
      tx: map(S.txns, txn),
      ac: map(S.accounts, a => [str(a.name), a.type, str(a.detail), str(a.pl), a.archived ? 1 : 0, str(a.store)]),
      jr: map(S.journals, j => [j.date, str(j.memo), str(j.store), line(j)]),
      ru: map(S.rules, r => [str(r.match), str(r.categoryId), str(r.store), str(r.rename), str(r.accountId), str(r.sign)]),
      st: map(S.stores, s => [str(s.name)]),
      rc: map(S.recons, r => [recSig(r), r.acct, r.end, r.bal]),
      doc: DOCS.map(([k]) => map(b[k], d => [docName(d), JSON.stringify(d)])),
    };
  }
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

  // Money as reports see it: nothing for an ignored line
  const money = t => (!t || t[T.off] ? null : [t[T.date], t[T.account], t[T.category], t[T.amount], t[T.store]]);
  const jrMoney = j => (j ? [j[0], j[2], j[3]] : null);
  // Lines whose money changed and that were, or would now be, in the locked time. `a` = how it was saved, `S` = now.
  function locked(a, S) {
    if (!a || !a.lock) return [];
    const out = [], b = snap(S), hit = (x, y) => {
      if (!x && !y) return false;
      if (x && y && same(x, y)) return false;
      return !!((x && x[0] <= a.lock) || (y && y[0] <= a.lock));
    };
    const ids = new Set([...a.tx.keys(), ...b.tx.keys()]);
    ids.forEach(id => { const x = a.tx.get(id), y = b.tx.get(id); if (hit(money(x), money(y))) { const t = x || y; out.push({ id, date: t[T.date], name: t[T.payee], cents: t[T.amount], how: !x ? 'new' : !y ? 'gone' : 'changed' }); } });
    new Set([...a.jr.keys(), ...b.jr.keys()]).forEach(id => { const x = a.jr.get(id), y = b.jr.get(id); if (hit(jrMoney(x), jrMoney(y))) { const j = x || y; out.push({ id, date: j[0], name: 'Journal: ' + j[1], cents: null, how: !x ? 'new' : !y ? 'gone' : 'changed' }); } });
    return out.sort((x, y) => x.date.localeCompare(y.date));
  }

  // The list of changes: { at, n: { 'txn+': 3, 'txn~category': 12, ... }, i: [items] } or null when nothing a person cares about changed.
  function diff(a, S) {
    const b = snap(S), n = {}, items = [], lock = a.lock;
    const an = new Map([...a.ac].map(([k, v]) => [k, v[0]])), bn = new Map([...b.ac].map(([k, v]) => [k, v[0]]));
    const acct = id => bn.get(id) || an.get(id) || '', shop = id => (b.st.get(id) || a.st.get(id) || [''])[0];
    const count = k => { n[k] = (n[k] || 0) + 1; };
    const add = x => { if (items.length < MAX_ITEMS) items.push(x); };
    const live = new Map((S.txns || []).map(t => [t.id, t]));
    const one = (t, k, id, f) => {
      const o = { k, o: 'txn', d: t[T.date], p: t[T.payee], c: t[T.amount], a: acct(t[T.account]), g: acct(t[T.category]) }, l = live.get(id);
      if (f) o.f = f;
      if (l && l.why && (k === '+' || (f && f.category))) o.w = String(l.why).slice(0, 140);
      if (l && l.auto && l.auto.cat === l.categoryId && !l.auto.ok && (k === '+' || (f && f.category))) o.ai = 1;
      return o;
    };
    b.tx.forEach((y, id) => {
      const x = a.tx.get(id);
      if (!x) { count('txn+'); add(one(y, '+', id)); return; }
      if (same(x, y)) return;
      const f = {};
      if (x[0] !== y[0]) f.date = [x[0], y[0]];
      if (x[1] !== y[1]) f.payee = [x[1], y[1]];
      if (x[2] !== y[2]) f.memo = [x[2].slice(0, 120), y[2].slice(0, 120)];
      if (x[3] !== y[3]) f.amount = [x[3], y[3]];
      if (x[4] !== y[4]) f.account = [acct(x[4]), acct(y[4])];
      if (x[5] !== y[5]) f.category = [acct(x[5]), acct(y[5])];
      if (x[6] !== y[6]) f.store = [shop(x[6]), shop(y[6])];
      if (x[7] !== y[7]) f.off = [x[7], y[7]];
      if (x[8] !== y[8]) f.check = [x[8], y[8]];
      if (x[9] !== y[9]) f.photos = [x[9], y[9]];
      const keys = Object.keys(f); count('txn~' + (keys.length === 1 ? keys[0] : 'more')); add(one(y, '~', id, f));
    });
    a.tx.forEach((x, id) => { if (!b.tx.has(id)) { count('txn-'); add(one(x, '-', id)); } });
    const simple = (x, y, o, name, fields) => {
      y.forEach((v, id) => {
        const u = x.get(id);
        if (!u) { count(o + '+'); add({ k: '+', o, p: name(v) }); return; }
        if (same(u, v)) return;
        const f = {}; (fields || []).forEach(([key, i, show]) => { if (u[i] !== v[i]) f[key] = [show ? show(u[i]) : u[i], show ? show(v[i]) : v[i]]; });
        count(o + '~'); add({ k: '~', o, p: name(v), ...(Object.keys(f).length ? { f } : {}) });
      });
      x.forEach((u, id) => { if (!y.has(id)) { count(o + '-'); add({ k: '-', o, p: name(u) }); } });
    };
    simple(a.ac, b.ac, 'account', v => v[0], [['name', 0], ['archived', 4], ['store', 5, shop]]);
    simple(a.jr, b.jr, 'journal', v => v[1] || 'Journal entry', [['date', 0]]);
    simple(a.ru, b.ru, 'rule', v => v[0], [['category', 1, acct]]);
    simple(a.st, b.st, 'store', v => v[0], [['name', 0]]);
    DOCS.forEach(([, o], i) => simple(a.doc[i], b.doc[i], o, v => v[0]));
    b.rc.forEach((v, id) => { if (!a.rc.has(id)) { count('rec+'); add({ k: '+', o: 'rec', p: acct(v[1]), d: v[2], c: v[3] }); } });
    a.rc.forEach((v, id) => { if (!b.rc.has(id)) { count('rec-'); add({ k: '-', o: 'rec', p: acct(v[1]), d: v[2], c: v[3] }); } });
    if (a.lock !== b.lock) { count('lock'); add({ k: '~', o: 'lock', f: { lock: [a.lock, b.lock] } }); }
    if (a.co !== b.co) { count('company'); add({ k: '~', o: 'company', p: b.co, f: { name: [a.co, b.co] } }); }
    if (!Object.keys(n).length) return null;
    const out = { at: Date.now(), n, i: items };
    if (lock && locked(a, S).length) out.lk = 1;
    return out;
  }

  // ---------------- in words ----------------
  const many = (n, one, more) => n + ' ' + (n === 1 ? one : more || one + 's');
  const WHAT = { txn: ['transaction'], account: ['account'], journal: ['journal entry', 'journal entries'], rule: ['bank rule'], store: ['store'], contact: ['customer or supplier', 'customers or suppliers'], item: ['item'], document: ['quote, invoice or bill', 'quotes, invoices or bills'] };
  const FIELD = { category: 'the category', payee: 'the name', memo: 'the memo', amount: 'the amount', date: 'the date', account: 'the account', store: 'the store', check: 'the check number', photos: 'the photo', more: 'details' };
  function headline(e, day) {
    const out = [], n = e.n || {}, first = o => (e.i || []).find(x => x.o === o) || {};
    (e.notes || []).forEach(x => out.push(x));
    const on = k => n[k] || 0;
    if (on('lock')) { const f = (first('lock').f || {}).lock || []; out.push(!f[1] ? 'Unlocked the books (they were locked through ' + day(f[0]) + ')' : 'Locked the books through ' + day(f[1])); }
    if (on('rec+')) { const r = first('rec'); out.push('Reconciled ' + r.p + ' through ' + day(r.d)); }
    if (on('rec-')) { const r = (e.i || []).find(x => x.o === 'rec' && x.k === '-') || {}; out.push('Undid the reconcile of ' + r.p + ' through ' + day(r.d)); }
    if (on('company')) out.push('Renamed the company');
    if (on('txn+')) {
      const adds = (e.i || []).filter(x => x.o === 'txn' && x.k === '+'), into = new Set(adds.map(x => x.a));
      out.push('Added ' + many(on('txn+'), 'transaction') + (into.size === 1 && adds.length ? (adds.length === on('txn+') ? ' to ' + adds[0].a : '') : ''));
    }
    Object.keys(FIELD).forEach(f => { if (on('txn~' + f)) out.push('Changed ' + FIELD[f] + ' on ' + many(on('txn~' + f), 'transaction')); });
    if (on('txn~off')) { const x = (e.i || []).filter(y => y.f && y.f.off); const back = x.length && x.every(y => !y.f.off[1]); out.push((back ? 'Put back ' : x.some(y => !y.f.off[1]) ? 'Left out or put back ' : 'Left out ') + many(on('txn~off'), 'transaction')); }
    if (on('txn-')) out.push('Deleted ' + many(on('txn-'), 'transaction'));
    Object.keys(WHAT).forEach(o => { if (o === 'txn') return; [['+', 'Added '], ['~', 'Changed '], ['-', 'Removed ']].forEach(([k, w]) => { if (on(o + k)) out.push(w + many(on(o + k), WHAT[o][0], WHAT[o][1])); }); });
    return out;
  }
  root.LedgerHistoryRules = { snap, diff, locked, headline, cents, MAX_ITEMS };
})(typeof window !== 'undefined' ? window : globalThis);
