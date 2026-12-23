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
  const close = (accounts, name) => { const w = key(name).split(' '); return accounts.some(a => { const have = key(a.name).split(' '); return w.every(x => have.indexOf(x) >= 0) && !(have.some(x => /^taxe?$/.test(x)) && !w.some(x => /^taxe?$/.test(x))); }); };   // "Payroll Taxes" is not payroll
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
    // money paid into the bank is always its own card, also when the same payee has refunds on a credit card
    groups.reduce((all, g) => {
      const dep = g.ts.filter(t => info(t).bankIn), other = g.ts.filter(t => !info(t).bankIn);
      if (!dep.length || !other.length) return all.concat(g);
      return all.concat({ gk: g.gk, ts: other }, { gk: g.gk, id: g.gk + '#in', ts: dep });
    }, []).forEach(g => {
      const i = info(g.ts[0]), kind = kindOf(i.skip, i.bankIn, g.ts[0].amount);
      if (kind && kind !== 'big') return add(g.gk, g.id || g.gk, g.ts, kind);
      const big = g.ts.filter(t => t.amount < -BIG), rest = g.ts.filter(t => !(t.amount < -BIG));
      if (rest.length) add(g.gk, g.gk, rest, '');
      big.forEach(t => add(g.gk, g.gk + '#' + t.id, [t], 'big'));
    });
    // biggest first; checks last (only the person can say what they were for)
    return out.sort((a, b) => (a.kind === 'check') - (b.kind === 'check') || Math.abs(b.total) - Math.abs(a.total) || b.n - a.n);
  }

  // ---------------- learned from the past ----------------
  // Every line this company has ever filed, from any source and any year. Computed from S alone; nothing is sent anywhere.
  // How much a line teaches: 0 = the app or the AI filed it by itself and nobody touched it (it must not learn from its own
  // guesses); 3 = a person chose, changed or accepted it, a rule, or it came filed from QuickBooks.
  const GUESS = /^(Sorted by the AI|Recognized |Bank describes|Merchant category|Same as before|You put this payee|A business I recognize|AI: )/;
  function weight(t) {
    if (t.auto) return t.categoryId === t.auto.cat ? 0 : 3;
    if (t.aiCat && t.categoryId !== t.aiCat) return 3;
    return t.why && GUESS.test(t.why) ? 0 : 3;
  }
  // a line a person put right after the app or the AI had filed it
  const corrected = t => (t.auto ? t.categoryId !== t.auto.cat : !!t.aiCat && t.categoryId !== t.aiCat);
  const median = list => { const s = list.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const times = n => n.toLocaleString('en-US') + (n === 1 ? ' time' : ' times');
  /* h = { norm(payee), simKey(t), skip(t) -> true for a line that says nothing (bank wording, card payment),
           risky(t) -> true for a person, a check, a tax or a loan }
     -> { teaching, recall(t) -> null or { level: 'high'|'medium'|'split'|'ask', catId, count, total, counts: [[catId, n]], why }, odd() } */
  function learn(S, h) {
    const acc = new Map((S.accounts || []).map(a => [a.id, a]));
    const stores = (S.stores || []).length > 0, exact = new Map(), sim = new Map(), shown = new Map();
    const teaches = id => { const a = acc.get(id); return !!a && !a.archived && !a.sys; };
    const push = (m, k, x) => { let l = m.get(k); if (!l) m.set(k, l = []); l.push(x); };
    const keys = t => { const dir = t.amount < 0 ? 'o' : 'i', s = h.simKey(t); return { ex: h.norm(t.payee) + '|' + dir, sim: s && s.indexOf('one:') !== 0 ? s : '' }; };
    let teaching = 0;
    (S.txns || []).forEach(t => {
      if (t.ignored || t.matchOf || t.transferWith || t.source === 'opening' || t.source === 'income' || !teaches(t.categoryId) || h.skip(t)) return;
      const w = weight(t); if (!w) return;
      const k = keys(t), x = { cat: t.categoryId, w, date: t.date || '', amt: Math.abs(t.amount), fixed: corrected(t), id: t.id };
      teaching++;
      push(exact, k.ex, x); if (k.sim) push(sim, k.sim, x);
      if (stores && t.store) { push(exact, k.ex + '@' + t.store, x); if (k.sim) push(sim, k.sim + '@' + t.store, x); }
      if (!shown.has(k.ex)) shown.set(k.ex, t.payee);
    });
    function judge(list, t) {
      const newest = list.reduce((d, x) => (x.date > d ? x.date : d), ''), year = d => +d.slice(0, 4) + (+d.slice(5, 7) - 1) / 12;
      const sum = new Map(), n = new Map(); let all = 0, fix = null;
      list.forEach(x => {
        const w = x.w / (1 + 0.5 * Math.max(0, year(newest) - year(x.date)));
        sum.set(x.cat, (sum.get(x.cat) || 0) + w); n.set(x.cat, (n.get(x.cat) || 0) + 1); all += w;
        if (x.fixed && (!fix || x.date >= fix.date)) fix = x;
      });
      let catId = '', best = 0; sum.forEach((v, k) => { if (v > best) { best = v; catId = k; } });
      let level = list.length === 1 ? 'medium' : best / all >= 0.9 ? 'high' : 'split';
      // the last correction by a person wins, unless lines after it went elsewhere again
      const told = fix && list.every(x => x.date <= fix.date || x.cat === fix.cat);
      if (told) { catId = fix.cat; level = 'high'; }
      const counts = Array.from(n).sort((a, b) => b[1] - a[1]), count = n.get(catId), a = acc.get(catId);
      // a person, a check, a tax or a loan needs a clear past: three or more, all the same. The owner's own money is always asked.
      if (level === 'high' && !told && (a.type === 'equity' || (h.risky(t) || a.type === 'liability') && (count < 3 || counts.length > 1))) level = 'medium';
      const usual = median(list.filter(x => x.cat === catId).map(x => x.amt)), amt = Math.abs(t.amount);
      let why = 'You put this payee under ' + a.name + ' ' + times(count) + ' before';
      // a payee with two usual amounts (two every month, say) is not "unusual" when the larger one comes: only an amount not seen twice before is
      const second = list.filter(x => x.cat === catId).map(x => x.amt).sort((a, b) => b - a)[1] || 0;
      if (level !== 'split' && amt > 500 && amt > usual * 5 && amt > second * 1.5) { level = 'ask'; why += ', but this is much more than usual'; }
      if (level === 'split') why = counts.slice(0, 3).map(c => acc.get(c[0]).name + ' ' + times(c[1])).join(', ');
      return { level, catId, count, total: list.length, counts, why };
    }
    function recall(t) {
      if (h.skip(t)) return null;
      const k = keys(t), tag = stores && t.store ? '@' + t.store : '';
      const find = tg => { const e = exact.get(k.ex + tg) || [], s = (k.sim && sim.get(k.sim + tg)) || []; return e.length >= 2 || e.length >= s.length ? e : s; };
      let list = find(tag);
      if (list.length) return judge(list, t);
      if (!tag || !(list = find('')).length) return null;
      const r = judge(list, t); if (r.level === 'high') r.level = 'medium';   // another store's habit is only a hint
      return r;
    }
    // one odd line among many of the same: worth a look, never changed by itself
    function odd() {
      const out = [];
      exact.forEach((list, k) => {
        if (k.indexOf('@') >= 0 || list.length < 10) return;
        const n = new Map(); list.forEach(x => n.set(x.cat, (n.get(x.cat) || 0) + 1));
        const top = Array.from(n).sort((a, b) => b[1] - a[1])[0];
        const other = list.filter(x => x.cat !== top[0]);
        if (other.length && other.length <= list.length * 0.05 && other.every(x => !x.fixed)) out.push({ payee: shown.get(k), n: list.length, ids: other.map(x => x.id), catId: top[0] });
      });
      return out;
    }
    return { teaching, recall, odd };
  }

  // names that are a loan or a lender
  const loanish = payee => /\b(loan|lending|mortgage|mtg|finance|financial services|sba|leasing)\b/i.test(String(payee || ''));

  // ---------------- what to suggest, and whether it is sure ----------------
  // know = { past: {name, level, why}, list: {name, why}, ai: {name, conf, why}, web: {name, conf, state, why} }
  // -> { name, from, conf, why } or null. The owner's own past comes first. The AI and the internet disagreeing is never "high".
  function suggestion(know) {
    const k = know || {};
    if (k.past) {
      if (k.past.level === 'split') return null;
      return { name: k.past.name, from: 'past', conf: k.past.level === 'high' ? 'high' : 'medium', why: k.past.why || '' };
    }
    const s = guess(k);
    if (s && s.conf === 'high' && !(k.list && k.list.name)) {
      const web = k.web && k.web.name && k.web.state === 'found' ? k.web : null, same = !!web && !!(k.ai && k.ai.name) && key(k.ai.name) === key(web.name);
      // The AI alone is never enough to file by itself (real books, Dec 23 2026: "ADS SECURITY" went to Advertising, "sure"):
      // the internet has to say the same. The internet's own sure answer is enough unless the AI has a clear other opinion.
      if (s.from === 'ai' && !(same && web.conf !== 'low')) s.conf = 'medium';
      if (s.from === 'web' && k.ai && k.ai.name && k.ai.conf !== 'low' && !same) s.conf = 'medium';
    }
    return s;
  }
  function guess(k) {
    if (k.list && k.list.name) return { name: k.list.name, from: 'list', conf: 'high', why: k.list.why || 'A business I recognize' };
    const ai = k.ai && k.ai.name ? { name: k.ai.name, from: 'ai', conf: k.ai.conf || 'low', why: k.ai.why || '' } : null;
    const web = k.web && k.web.name && k.web.state !== 'none' ? { name: k.web.name, from: 'web', conf: k.web.state === 'found' ? k.web.conf || 'low' : 'low', why: k.web.why || '' } : null;
    if (ai && ai.conf === 'high' && !(web && web.conf === 'high' && key(web.name) !== key(ai.name))) return ai;
    if (web && (web.conf === 'high' || !ai || (ai.conf === 'low' && web.conf === 'medium'))) return web;
    return ai || web;
  }
  // Only an ordinary income or expense category that already exists can be on the "I'm sure" list
  function isSure(item, sug, account) {
    if (!sug || sug.conf !== 'high' || !account || account.sys) return false;
    // a guess never books money paid out as income; and nothing is filed into a bank or card account by itself (only a match may)
    if (sug.from !== 'past' && account.type === 'income' && item.dir === 'out') return false;
    if (account.detail === 'bank' || account.detail === 'credit') return false;
    const usual = account.type === 'expense' || account.type === 'income';
    // the owner's own clear past also settles a person, a check, a tax or a loan payment (learn() asks for three, all the same)
    if (sug.from === 'past') return (!item.kind && (usual || account.type === 'asset')) || (['', 'person', 'check', 'tax'].indexOf(item.kind) >= 0 && (usual || account.type === 'liability'));
    // a tax the bank's text names beyond doubt (state unemployment = Payroll Taxes, payeeclean.js `cat`)
    if (item.kind === 'tax') return sug.from === 'list' && account.type === 'expense';
    return !item.kind && usual && !loanish(item.payee);
  }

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
  // keeps only the fields that changed in a changed line, so a run of a thousand lines stays small in the books
  function pack(change) {
    Object.keys(change || {}).forEach(k => {
      const c = change[k]; if (c.type !== 'list') return;
      c.items = c.items.map(x => {
        if (x.b === undefined || x.a === undefined) return x;
        const f = {};
        new Set(Object.keys(x.b).concat(Object.keys(x.a))).forEach(n => { if (!eq(x.b[n], x.a[n])) f[n] = [x.b[n] === undefined ? null : x.b[n], x.a[n] === undefined ? null : x.a[n], (x.b[n] === undefined ? 1 : 0) + (x.a[n] === undefined ? 2 : 0)]; });
        return { id: x.id, f };
      });
    });
    return change;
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
          if (x.f) {
            if (!cur) { kept++; return; }
            const names = Object.keys(x.f), was = i => (x.f[i][2] & 1 ? undefined : x.f[i][0]), now_ = i => (x.f[i][2] & 2 ? undefined : x.f[i][1]);
            if (names.every(i => eq(cur[i], now_(i)))) {
              names.forEach(i => put(cur, i, was(i)));
              // cardpay.js notes a match it finds in the books later on: the note goes with the match, or the two would never be matched again
              if (x.f.transferWith && !cur.transferWith && !x.f.cardAuto && cur.cardAuto && cur.cardAuto.how === 'matched') delete cur.cardAuto;
            } else if (!names.every(i => eq(cur[i], was(i)))) kept++;
            return;
          }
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

  root.LedgerDoBooksRules = { STEPS, BIG, STANDARD, key, sameName, standard, missing, kindOf, items, suggestion, isSure, likely, diff, pack, revert, weight, learn, loanish };
})(typeof window !== 'undefined' ? window : globalThis);
