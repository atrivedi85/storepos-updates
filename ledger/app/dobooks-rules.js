/* "Do my books" (Dec 22 2026): the parts that need no screen. What kind of card a payee gets, what counts as sure, which category
   buttons to offer, which new categories may be proposed, and the record that lets every step be undone. No DOM here; tested
   with ledger/test/dobooks.test.mjs. The screens are dobooks.js. */
(function (root) {
  'use strict';
  // the order the work goes in, with the words shown while each runs
  const STEPS = [
    ['match', 'Matching card payments and transfers…'],
    ['memory', 'Using your Bank Rules and past choices…'],
    ['list', 'Recognizing well-known businesses…'],
    ['ai', 'Asking the AI bookkeeper…'],
    ['web', 'Looking up the rest on the internet…']
  ];
  const BIG = 2500;

  // The only categories ever proposed as new ones (and only when the books have none like it). [name, type, detail]
  const STANDARD = [
    ['Payroll', 'expense'], ['Contract Labor', 'expense'], ['Payroll Taxes', 'expense'], ['Property Taxes', 'expense'],
    ['Sales & Occupancy Tax Paid', 'expense'], ['Legal & Accounting', 'expense'], ['Supplies', 'expense'], ['Office Supplies', 'expense'],
    ['Repairs & Maintenance', 'expense'], ['Utilities', 'expense'], ['Phone & Internet', 'expense'], ['Software & Subscriptions', 'expense'],
    ['Advertising & Marketing', 'expense'], ['Insurance', 'expense'], ['Travel', 'expense'], ['Auto & Fuel', 'expense'],
    ['Dining & Meals', 'expense'], ['Groceries', 'expense'], ['Shipping & Postage', 'expense'], ['Rent & Lease', 'expense'],
    ['Bank & Card Fees', 'expense'], ['Interest Paid', 'expense'], ['Contractors', 'expense'], ['Shopping', 'expense'],
    ["Owner's Draw", 'equity'], ['Furniture & Equipment', 'asset']
  ];
  const key = name => String(name || '').toLowerCase().replace(/&|\band\b/g, ' ').replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean)
    .map(w => w.replace(/ies$/, 'y').replace(/([^s])s$/, '$1')).join(' ');
  // an account that already is this name, however it is spelled ("Repairs and Maintenance", "Supply" for "Supplies")
  const sameName = (accounts, name) => accounts.find(a => key(a.name) === key(name));
  const standard = name => STANDARD.find(s => key(s[0]) === key(name));
  // standard names the books don't have yet (offered to the AI and the look-up as extra choices)
  // (not offered when the books have something close: "Hotel Supplies" already covers "Supplies")
  const close = (accounts, name) => { const w = key(name).split(' '); return accounts.some(a => { const have = key(a.name).split(' '); return w.every(x => have.indexOf(x) >= 0); }); };
  const missing = (accounts, types) => STANDARD.filter(s => (types || ['expense']).indexOf(s[1]) >= 0 && !close(accounts, s[0])).map(s => ({ name: s[0], type: s[1] }));

  // ---------------- what kind of card ----------------
  // skip = LedgerPayee.clean(payee).skip; bankIn = money into a bank account; amounts = the lines' amounts
  function kindOf(skip, bankIn, amount) {
    if (skip === 'transfer' || skip === 'wire' || skip === 'cardpay') return 'transfer';
    if (bankIn) return 'deposit';
    if (skip === 'check') return 'check';
    if (skip === 'tax') return 'tax';
    if ((skip === 'person' || skip === 'p2p') && amount < 0) return 'person';
    if (amount < -BIG) return 'big';
    return '';
  }
  /* groups: [{ gk, ts: [txn] }] from the app's own grouping. info(t) -> { skip, bankIn }.
     A single purchase over $2,500 gets a card of its own, apart from the small ones of the same payee. */
  function items(groups, info) {
    const out = [];
    const add = (gk, id, ts, kind) => {
      const dates = ts.map(t => t.date).sort();
      out.push({ id, gk, kind, ids: ts.map(t => t.id), payee: ts[0].payee, dir: ts[0].amount < 0 ? 'out' : 'in', n: ts.length,
        total: Math.round(ts.reduce((a, t) => a + t.amount, 0) * 100) / 100, first: dates[0], last: dates[dates.length - 1],
        accounts: Array.from(new Set(ts.map(t => t.accountId))), checkNum: ts[0].checkNum || '' });
    };
    groups.forEach(g => {
      const i = info(g.ts[0]), kind = kindOf(i.skip, i.bankIn, g.ts[0].amount);
      if (kind && kind !== 'big') return add(g.gk, g.gk, g.ts, kind);
      const big = g.ts.filter(t => t.amount < -BIG), rest = g.ts.filter(t => !(t.amount < -BIG));
      if (rest.length) add(g.gk, g.gk, rest, '');
      big.forEach(t => add(g.gk, g.gk + '#' + t.id, [t], 'big'));
    });
    return out.sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || b.n - a.n);
  }

  // ---------------- what to suggest, and whether it is sure ----------------
  // know = { list: {name, why}, ai: {name, conf, why}, web: {name, conf, state, why} }  -> { name, from, conf, why } or null
  function suggestion(know) {
    const k = know || {};
    if (k.list && k.list.name) return { name: k.list.name, from: 'list', conf: 'high', why: k.list.why || 'A business I recognize' };
    const ai = k.ai && k.ai.name ? { name: k.ai.name, from: 'ai', conf: k.ai.conf || 'low', why: k.ai.why || '' } : null;
    if (ai && ai.conf === 'high') return ai;
    const web = k.web && k.web.name && k.web.state !== 'none' ? { name: k.web.name, from: 'web', conf: k.web.state === 'found' ? k.web.conf || 'low' : 'low', why: k.web.why || '' } : null;
    if (web && (web.conf === 'high' || !ai || (ai.conf === 'low' && web.conf === 'medium'))) return web;
    return ai || web;
  }
  // Only an ordinary income or expense category that already exists can be on the "I'm sure" list
  const isSure = (item, sug, account) => !!sug && !item.kind && sug.conf === 'high' && !!account && (account.type === 'expense' || account.type === 'income') && !account.sys;

  // ---------------- category buttons ----------------
  const words = s => String(s || '').toLowerCase().split(/[^a-z&]+/).filter(w => w.length >= 4);
  /* Up to `max` likely category ids: the AI's other choices, what similar payees in these books went under, then the categories
     used most for money going the same way. ok(id) says whether this category may be used for these lines. */
  function likely({ item, accounts, txns, first, ok, max }) {
    const by = new Map(accounts.map(a => [a.id, a])), used = new Map(), near = new Map(), mine = new Set(words(item.payee));
    const real = id => { const a = by.get(id); return !!a && !a.archived && !a.sys; };
    txns.forEach(t => {
      if (t.ignored || !real(t.categoryId) || (t.amount < 0 ? 'out' : 'in') !== item.dir) return;
      used.set(t.categoryId, (used.get(t.categoryId) || 0) + 1);
      if (words(t.payee).some(w => mine.has(w))) near.set(t.categoryId, (near.get(t.categoryId) || 0) + 1);
    });
    const ranked = m => Array.from(m).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const spare = accounts.filter(a => a.type === (item.dir === 'out' ? 'expense' : 'income')).sort((a, b) => a.name.localeCompare(b.name)).map(a => a.id);
    const out = [];
    (first || []).concat(ranked(near), ranked(used), spare).forEach(id => { if (out.length < (max || 6) && id && out.indexOf(id) < 0 && real(id) && ok(id)) out.push(id); });
    return out;
  }

  // ---------------- the record of a step, for Undo ----------------
  // Only what changed is kept: single lines of the lists (transactions, accounts, rules…), single entries of the settings.
  const copy = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const idList = v => Array.isArray(v) && v.every(x => x && typeof x === 'object' && x.id !== undefined);
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  // before and after are copies of the whole books. -> what changed, or null
  function diff(before, after) {
    const out = {};
    new Set(Object.keys(before).concat(Object.keys(after))).forEach(k => {
      const b = before[k], a = after[k];
      if (eq(b, a)) return;
      if ((b === undefined || idList(b)) && (a === undefined || idList(a))) {
        const was = new Map((b || []).map((x, i) => [x.id, [x, i]])), now = new Map((a || []).map(x => [x.id, x])), items = [];
        (a || []).forEach(x => { const old = was.get(x.id); if (!old) items.push({ id: x.id, a: x }); else if (!eq(old[0], x)) items.push({ id: x.id, b: old[0], a: x }); });
        was.forEach(([x, i], id) => { if (!now.has(id)) items.push({ id, b: x, i }); });
        out[k] = { type: 'list', items, made: b === undefined };
      } else if ((b === undefined || plain(b)) && (a === undefined || plain(a))) {
        const subs = {};
        new Set(Object.keys(b || {}).concat(Object.keys(a || {}))).forEach(s => { if (!eq((b || {})[s], (a || {})[s])) subs[s] = { b: (b || {})[s], a: (a || {})[s] }; });
        out[k] = { type: 'map', subs, made: b === undefined };
      } else out[k] = { type: 'value', b, a };
    });
    return Object.keys(out).length ? out : null;
  }
  const refill = (o, from) => { Object.keys(o).forEach(k => delete o[k]); Object.assign(o, copy(from)); };
  const put = (o, k, v) => { if (v === undefined) delete o[k]; else o[k] = copy(v); };
  /* Puts a step back. A line or a setting changed since (another device, another window, the person) is left as it is.
     -> { kept: how many were left alone } */
  function revert(S, change) {
    let kept = 0;
    // accounts last: a new category only goes once no line uses it any more
    Object.keys(change || {}).sort((x, y) => (x === 'accounts') - (y === 'accounts')).forEach(k => {
      const c = change[k];
      if (c.type === 'value') { if (eq(S[k], c.a)) put(S, k, c.b); else if (!eq(S[k], c.b)) kept++; return; }
      if (c.type === 'map') {
        const now = S[k] || (S[k] = {});
        Object.keys(c.subs).forEach(s => { const x = c.subs[s]; if (eq(now[s], x.a)) put(now, s, x.b); else if (!eq(now[s], x.b)) kept++; });
      } else {
        const now = S[k] || (S[k] = []), at = new Map(now.map(x => [x.id, x])), drop = new Set();
        c.items.forEach(x => {
          const cur = at.get(x.id);
          if (x.a === undefined) { if (!cur) now.splice(Math.min(x.i, now.length), 0, copy(x.b)); }
          else if (!cur) { if (x.b !== undefined) kept++; }
          else if (x.b === undefined) {
            if (eq(cur, x.a) && !(k === 'accounts' && (S.txns || []).some(t => t.categoryId === x.id || t.accountId === x.id))) drop.add(x.id); else kept++;
          } else if (eq(cur, x.a)) refill(cur, x.b); else if (!eq(cur, x.b)) kept++;
        });
        if (drop.size) { const left = now.filter(x => !drop.has(x.id)); now.length = 0; left.forEach(x => now.push(x)); }
      }
      if (c.made && !Object.keys(S[k]).length) delete S[k];
    });
    return { kept };
  }

  // ---------------- the pop-up ----------------
  // May "42 payees are waiting" be shown now?
  function mayPop(x) {
    return !!(x.waiting > 0 && x.canEdit && x.laterOn !== x.today && !x.opened && !x.dialog && !x.typing && !x.busy && x.quiet &&
      ['accounts', 'dashboard', 'register', 'import'].indexOf(x.view) >= 0);
  }

  root.LedgerDoBooksRules = { STEPS, BIG, STANDARD, key, sameName, standard, missing, kindOf, items, suggestion, isSure, likely, diff, revert, mayPop };
})(typeof window !== 'undefined' ? window : globalThis);
