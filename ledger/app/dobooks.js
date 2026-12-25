/* "Do my books" (Dec 22 2026): everything waiting in the books, done by clicks only. There is not one box to type in here, on any
   step unless the person presses "Answer in my own words"; every path also finishes by clicks alone. It runs the app's own steps in order (card payments and transfers, Bank Rules and remembered payees, the built-in list,
   the AI, the internet look-up), then shows what it is sure of on one screen and the rest one card at a time.
   Nothing is filed without a click (rules, remembered payees and card matching work by themselves, as they always have), and
   every step can be undone. The parts without a screen are in dobooks-rules.js. Loaded by bridge.js after payeelookup.js. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, R = window.LedgerDoBooksRules, CP = window.LedgerCardPay;
  if (!L || !SV || !R || !CP || !L.viewState.ai) return;
  const { C, M, views, acts, viewState, esc, money, usDate, acc } = L;
  const ST = viewState.ai, S = () => L.S, H = () => ST.h || {};
  const canEdit = () => SV.current().role !== 'view';
  const n_ = (n, w) => n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
  const copy = () => JSON.parse(JSON.stringify(S()));

  // ---------------- what is waiting ----------------
  const waitingTxns = () => L.live().filter(t => L.isUncat(t) && !(L.lockedOn && L.lockedOn(t.date)) && t.source !== 'income' && t.source !== 'opening' && !t.matchOf && !t.transferWith)
    .sort((a, b) => b.date.localeCompare(a.date));
  const classify = t => {
    if (ST.lookup) return ST.lookup.classify(t);
    const c = window.LedgerPayee.clean(t.payee, { own: [S().company] }); return { name: c.q, skip: c.why, kind: c.skip };
  };
  // the card payment questions, and every other payee still waiting
  function queue(skipped) {
    const waits = CP.waiter(S()), rest = waitingTxns().filter(t => !waits(t) && !(skipped && skipped.has(t.id)));
    const pays = CP.groups(S()).filter(g => !(skipped && g.ids.every(id => skipped.has(id))))
      .map(g => ({ id: 'cp:' + g.key, kind: 'cardq', ids: g.ids, g }));
    const groups = L.similarGroups(rest).map(g => ({ gk: L.similarKey(g.ts[0]), ts: g.ts }));
    const items = R.items(groups, t => ({ skip: (k => (k === 'card' ? 'cardpay' : k))(classify(t).kind), bankIn: L.isBankDeposit(t) }));
    return { pays, items };
  }
  // while the sorting by itself is still looking a payee up, it is not a question yet
  const asking = item => !(window.LedgerAutoBooks && window.LedgerAutoBooks.unsettled(item));
  // checks without a picture are one question together (checkpics.js), unless the person said "ask me without pictures"
  const CK = () => window.LedgerCheckPics;
  const blindItem = item => !!CK() && !CK().noPics && item.kind === 'check' && linesOf(item).every(CK().needs);
  const count = () => { const q = queue(), items = q.items.filter(asking); return q.pays.length + new Set(items.filter(i => !blindItem(i)).map(i => i.gk)).size + (items.some(blindItem) ? 1 : 0); };
  // a check the bank names only "On-Us Check": whatever is suggested comes from the name read on it, never from those words
  const bankCheck = item => item.kind === 'check' && C.isBankWording(item.payee) && !!CK();
  const paidTo = item => (run && run.paid[item.id]) || (CK() ? CK().nameOf(linesOf(item)[0]) : '');
  const linesOf = item => { const set = new Set(item.ids); return S().txns.filter(t => set.has(t.id)); };
  // the card's own transactions, on every question (cardpayui.js)
  const TL = () => window.ledgerTxnList;
  const linesBox = (item, o) => (TL() ? TL()(linesOf(item), Object.assign({ key: item.g ? item.g.key : item.id }, o)) : '');
  const stillWaiting = ids => { const set = new Set(ids); return waitingTxns().filter(t => set.has(t.id)); };

  // ---------------- what is known about a payee, and the suggestion ----------------
  const accountNamed = name => { const a = R.sameName(S().accounts.filter(x => !x.archived), name); return a && !a.sys ? a : null; };
  let PAST = null;
  const pastNow = () => (PAST = L.memorized().past);
  function recallOf(item) {
    const t = linesOf(item)[0]; if (!t || item.kind === 'deposit' || item.kind === 'transfer') return null;
    const p = (PAST || pastNow()).recall(t); if (!p || !acc(p.catId)) return null;
    return { name: acc(p.catId).name, level: p.level, why: p.why, counts: p.counts, told: p.told };
  }
  /* For a person who said "sort by myself": where one line of this card goes without a question, or null (dobooks-rules.js `own`).
     -> { name, src, why, catId } or { name, src, why, isNew: 'expense' } for a standard category the books don't have yet */
  // payees that mostly pay this company: three deposits or more under the same first words
  function payers(r) {
    if (r.payers) return r.payers;
    const n = new Map(); S().txns.forEach(t => { if (t.amount > 0 && !t.ignored && L.isBankDeposit(t)) { const k = C.normPayee(t.payee); if (k) n.set(k, (n.get(k) || 0) + 1); } });
    return (r.payers = new Set(Array.from(n).filter(x => x[1] >= 3).map(x => x[0])));
  }
  function decide(item, t, r) {
    const know = r.know[item.gk] || {}, p = (PAST || pastNow()).recall(t), past = p && acc(p.catId) ? { name: acc(p.catId).name, level: p.level, why: p.why, told: p.told } : null;
    // a bank's own fee is a bank fee, whatever was filed under these first words before
    const fee = R.isFee(t);
    const d = R.own(item, fee ? { list: know.list || { name: 'Bank & Card Fees', why: 'A bank fee' }, past: past && /fee|charge|bank/i.test(past.name) ? past : null } : Object.assign({}, know, { past, payer: t.amount < 0 && payers(r).has(C.normPayee(t.payee)) }), classify(t).name);
    if (!d) return null;
    const a = accountNamed(d.name);
    if (a) return R.ownOk(item, d, a, t.amount) && L.allowedCat(t, a.id) ? Object.assign(d, { catId: a.id, name: a.name }) : null;
    const std = R.standard(d.name);
    if (!std || std[1] !== 'expense' || R.sameName(S().accounts, std[0]) || !R.ownOk(item, d, { type: 'expense' }, t.amount)) return null;
    return Object.assign(d, { name: std[0], isNew: 'expense' });
  }
  function suggest(item, r = run) {
    if (!r) return null;
    if (bankCheck(item)) {
      const t = linesOf(item)[0], p = t && CK().suggestFor(t, paidTo(item));
      return p ? { name: acc(p.catId).name, catId: p.catId, from: p.from, conf: p.conf, why: p.why } : null;
    }
    const s = R.suggestion(Object.assign({}, r.know[item.gk], { past: recallOf(item) })); if (!s) return null;
    // for a person, a check or a tax a low guess is no answer
    if (['person', 'check', 'tax'].indexOf(item.kind) >= 0 && s.conf === 'low') return null;
    if (item.kind === 'deposit' || item.kind === 'transfer') return null;
    const ts = linesOf(item), a = accountNamed(s.name);
    if (a) return ts.every(t => L.allowedCat(t, a.id)) ? Object.assign(s, { catId: a.id, name: a.name }) : null;
    const std = R.standard(s.name);
    // never a second category with a name the books already have (a hidden one too)
    if (!std || R.sameName(S().accounts, std[0])) return null;
    return Object.assign(s, { name: std[0], isNew: std[1] });
  }
  const sure = (item, r = run) => { const s = suggest(item, r); return !!s && R.isSure(item, s, s.catId && acc(s.catId)); };
  const autoMode = () => ((S().auto || {}).by || {})[SV.me.username];   // true, false, or not asked yet

  // ---------------- one run ----------------
  let run = null, gen = 0;
  const newRun = () => ({ journal: [], skipped: new Set(), start: new Set(), know: {}, unticked: new Set(), store: {}, sureDone: false, sub: null,
    working: '', notes: {}, msg: '', last: null, done: false, undone: false, webNo: false, looking: '', failed: false, at: 0,
    own: '', words: {}, got: {}, asking: '', ownMsg: '', mic: false, shown: new Set(),
    quiet: false, keep: null, onStep: null, onBatch: null, did: false, paid: {}, told: {} });

  // Does something to the books, saves, and remembers what changed so it can be put back.
  function record(fn, meta) {
    const before = copy();
    fn();
    const change = R.diff(before, copy());
    if (!change && !(meta && meta.skip)) return null;
    const entry = Object.assign({ change }, meta || {});
    run.journal.push(entry);
    if (change && entry.said) sitting.push(Object.assign(entry, { file: SV.current().file }));
    if (change) { L.save(); L.updateBadge(); }
    return entry;
  }

  // What the person answered since the page was opened, over all the runs: the "You answered" part of "What was done".
  // Entries are the ones in run.journal (with `said`: what was answered about which lines); what is undone is forgotten.
  let sitting = [];
  const forget = entry => { sitting = sitting.filter(e => e !== entry); };

  // What a search wrote in the books, and nothing else. The search takes minutes: whatever the person or another device does in
  // the meantime must never become part of the run, or Undo would take it away.
  const found = () => JSON.parse(JSON.stringify({ payeeInfo: S().payeeInfo }));
  // ---------------- the work it does by itself ----------------
  const paint = () => { if (dlg.open) draw(); };
  const step = (name, extra, r = run) => { r.at = Date.now(); r.working = R.STEPS.find(s => s[0] === name)[1] + (extra ? ' ' + extra : ''); if (r.onStep) r.onStep(); else paint(); };
  const breathe = () => new Promise(r => setTimeout(r, 30));
  async function work() {
    const me = ++gen, r = run, on = () => me === gen && run === r && dlg.open;
    r.sub = null; r.msg = ''; r.notes = {}; r.failed = false; r.at = Date.now();
    step('match'); await breathe(); if (!on()) return;
    record(() => { L.matchTransfers(); }, { auto: true });
    step('memory'); await breathe(); if (!on()) return;
    record(() => {
      const memo = L.memorized(), waits = CP.waiter(S());
      waitingTxns().forEach(t => {
        if (waits(t)) return;
        const trial = Object.assign({}, t), how = L.autoCategorize(trial, memo);
        if (how !== 'rule' && how !== 'memo') return;
        Object.keys(t).forEach(k => { if (!(k in trial)) delete t[k]; }); Object.assign(t, trial);
      });
    }, { auto: true });
    step('list'); await breathe(); if (!on()) return;
    listStep(r);

    let st = null; try { st = await H().status(); } catch (e) { /* treated as off */ }
    if (!on()) return;
    await askAI(st, on, r);
    if (!on()) return;
    await searchWeb(st, on, r);
    if (!on()) return;
    r.working = ''; paint();
  }
  // what the built-in list of businesses says
  function listStep(r) {
    const memo = L.memorized();
    queue(r.skipped).items.forEach(item => {
      const g = item.kind === 'tax' && item.dir === 'out' ? govOf(item) : null;
      if (g && g.cat) { const k = r.know[item.gk] || (r.know[item.gk] = {}); k.list = { name: g.cat, why: g.agency + ': ' + g.what.toLowerCase() }; return; }
      if (item.kind && item.kind !== 'big') return;
      const t = linesOf(item)[0], trial = Object.assign({}, t), how = L.autoCategorize(trial, memo);
      const k = r.know[item.gk] || (r.know[item.gk] = {});
      if (how === 'smart') k.list = { name: acc(trial.categoryId).name, why: trial.why };
      else if (S().smartCats !== false && t.amount < 0) { const hit = M.lookup(t.payee, t.memo, t.sic); if (hit) k.list = { name: (accountNamed(hit.category) || {}).name || hit.category, why: hit.why }; }
    });
  }

  const AI = () => window.LedgerAI;
  const needsAI = (r, x) => ['', 'big', 'person', 'tax', 'check'].indexOf(x.kind) >= 0 && !bankCheck(x) && !(r.know[x.gk] || {}).list && !(r.know[x.gk] || {}).ai && !recallOf(x);
  async function askAI(st, on, r) {
    const todo = () => queue(r.skipped).items.filter((x, i, all) => needsAI(r, x) && all.findIndex(y => y.gk === x.gk) === i);
    const list = todo();
    if (!list.length) return;
    if (!navigator.onLine) { r.failed = true; r.notes.ai = 'There is no internet connection, so I did not ask the AI.'; return; }
    if (!(st && st.ok && st.hasText)) { r.notes.ai = 'The AI computer is off, so I did not ask the AI.'; return; }
    step('ai', '', r);
    if (!r.quiet && AI() && !(await AI().ready(AI().use() === false))) { if (on()) r.notes.ai = AI().use() === false ? 'AI is turned off for this company, so I did not ask the AI.' : 'I did not ask the AI.'; return; }
    const extra = R.missing(S().accounts, ['expense', 'equity']);
    for (let i = 0; i < list.length && on(); i += 20) {
      const batch = list.slice(i, i + 20).map(item => ({ item, t: linesOf(item)[0] })).filter(x => x.t);
      step('ai', (i + batch.length) + ' of ' + list.length + ' payees', r);
      try {
        const res = await H().categorize(batch.map(x => x.t), extra);
        const by = new Map((res.results || []).map(x => [x.id, x]));
        batch.forEach(({ item, t }) => { const x = by.get(t.id), k = r.know[item.gk] || (r.know[item.gk] = {}); k.ai = x ? { name: x.category, conf: x.confidence, why: String(x.reason || '').slice(0, 200) } : {}; });   // kept on every line it files
        if (r.onBatch && on()) await r.onBatch(batch.map(x => x.item));
      } catch (e) { if (on()) { r.failed = true; r.notes.ai = e.status ? 'The AI stopped: ' + e.message : 'The connection dropped while asking the AI.'; } return; }
    }
  }
  const webUp = st => !!(ST.lookup && st && st.payeeLookup);
  // what the look-up found, from its own rows
  function takeWeb(gk, r = run) {
    const x = ST.lookup.row(gk); if (!x || x.state === 'wait') return;
    const k = r.know[gk] || (r.know[gk] = {});
    k.web = { name: x.cname || ((x.sugg && acc(x.sugg)) || {}).name || '', conf: x.conf, state: x.state, why: x.why, what: x.what, link: x.link };
  }
  async function searchWeb(st, on, r) {
    const keys = queue(r.skipped).items.filter(item => {
      const k = r.know[item.gk] || {}, t = linesOf(item)[0];
      const p = recallOf(item);
      return (item.kind === '' || item.kind === 'big') && !k.list && !k.web && !classify(t).skip && !R.isFee(t) && (!p || (autoMode() === true && p.level === 'medium'));
    }).map(i => i.gk).filter((k, i, all) => all.indexOf(k) === i);
    if (!keys.length) return;
    if (!webUp(st)) { r.notes.web = 'The computer that searches the internet is off, so I did not look anything up.'; return; }
    if (r.webNo) return;
    step('web', '', r);
    if (!r.quiet && AI() && !(await AI().ready(AI().use() === false) && on() && await AI().lookupReady())) { if (on()) { r.webNo = true; r.notes.web = 'I did not look anything up on the internet.'; } return; }
    if (!on()) return;
    const before = found();
    const res = await ST.lookup.run(keys, { extra: R.missing(S().accounts, ['expense', 'equity']).map(x => x.name), tick: (d, total) => { if (on()) step('web', Math.min(total, d + 1) + ' of ' + total, r); } });
    keys.forEach(k => takeWeb(k, r));
    // what was found is kept in the books (so a payee is not searched twice): part of this run, so Undo takes it back too
    const change = R.diff(before, found()); if (change) { if (r.keep) r.keep(change); else r.journal.push({ change, auto: true }); }
    if (res.phase === 'error') { r.failed = true; r.notes.web = res.error; } else if (res.refused) r.notes.web = 'The search site refused more searches for now.';
  }
  async function lookOne(item) {
    const r = run, me = gen;
    if (AI() && !(await AI().ready())) return;
    if (AI() && !(await AI().lookupReady())) return;
    if (run !== r || gen !== me) return;
    r.looking = item.id; paint();
    const before = found();
    let res;
    try { res = await ST.lookup.run([item.gk], { again: true, extra: R.missing(S().accounts, ['expense', 'equity']).map(x => x.name) }); } catch (e) { res = { phase: 'error', error: 'The connection dropped. Press Look up to try again.' }; }
    takeWeb(item.gk);
    const change = R.diff(before, found()); if (change) r.journal.push({ change, auto: true });
    if (run !== r || r.looking !== item.id) return;
    r.looking = '';
    r.msg = res.phase === 'error' ? res.error : res.refused ? 'The search site refused for now. Try again later.' : '';
    paint();
  }

  // ---------------- filing ----------------
  function makeAccount(name, type) {
    if (['asset', 'liability', 'equity', 'income', 'expense'].indexOf(type) < 0) throw new Error('No such kind of category: ' + type);   // reports would leave it out
    const have = R.sameName(S().accounts.filter(a => !a.archived), name); if (have) return have.id;
    const id = L.uid(); S().accounts.push({ id, name, type, detail: 'other', sys: '' }); return id;
  }
  // the same way as "Category for all of them" on Transactions. -> the lines that were filed
  function file(item, catId, storeId, r = run) {
    const ts = stillWaiting(item.ids); if (!ts.length) return [];
    if (storeId) ts.forEach(t => { if (!L.storeOf(t)) t.store = storeId; });
    L.applyToGroup(ts.map(t => t.id), catId);
    const done = ts.filter(t => t.categoryId === catId);
    const ai = !r.quiet && (r.know[item.gk] || {}).ai, aiAcc = ai && ai.name && accountNamed(ai.name);
    if (aiAcc && H().logResult) done.forEach(t => H().logResult(t, aiAcc.id, catId));
    const info = (S().payeeInfo || {})[C.normPayee(item.payee)]; if (info && done.length) info.catId = catId;
    const to = acc(catId);
    if (to && (to.type === 'asset' || to.type === 'liability') && !to.sys) L.matchTransfers();
    return done.map(t => t.id);
  }
  const needsStore = item => !!(L.stores() || []).length && item.kind !== 'cardq' && linesOf(item).some(t => !L.storeOf(t));
  function storeFor(item) {
    if (!needsStore(item)) return '';
    const picked = run ? run.store : {};   // the run that starts by itself has no window, so nothing was picked
    if (picked[item.id] === undefined) picked[item.id] = (ST.storeGuess && ST.storeGuess(linesOf(item)[0])) || '';
    return picked[item.id];
  }
  // Another window or device saved first: the app takes its copy and our change is not in it. Say so and show the payee again.
  function verify(ids, entry) {
    const r = run;
    SV.flushed().then(() => setTimeout(() => {
      if (run !== r || !ids.length || stillWaiting(ids).length !== ids.length) return;
      const i = r.journal.indexOf(entry); if (i < 0) return;   // the person undid it himself in the meantime: nothing was lost
      r.journal.splice(i, 1); forget(entry);
      r.msg = 'The books were changed on another device, so that was not saved. Here it is again.'; r.last = null; r.done = false; paint();
    }, 100));
  }
  // would the next line from this payee go there anyway (rules and the app's memory)?
  function remembered(id, catId) {
    const t = S().txns.find(x => x.id === id); if (!t) return true;
    const trial = Object.assign({}, t, { id: 'next', memo: '' }); trial.categoryId = (L.sysAcc(t.amount < 0 ? 'uncatOut' : 'uncatIn') || {}).id;
    L.autoCategorize(trial, L.memorized());
    return trial.categoryId === catId;
  }
  // "sort by myself" (autobooks.js): the other waiting lines of an answered payee go the same way, in the same step
  const learnFrom = ids => (window.LedgerAutoBooks ? window.LedgerAutoBooks.learn(ids, { inStep: true }) : null);
  // an answered check takes the name read on it (or the one the person typed), the same way as in the chat
  function nameChecks(item) {
    if (!bankCheck(item) || !ST.nameCheck) return item.payee;
    const name = paidTo(item), words = run.told[item.id] || '';
    if (name || words) stillWaiting(item.ids).forEach(t => ST.nameCheck(t, { payee: name, memo: (t.checkRead || {}).memo || '', words }));
    return name || item.payee;
  }
  // one click that files one card
  function choose(item, target) {
    const store = storeFor(item);
    let filed = [], name = '', catId = '', more = null, payee = item.payee;
    const said = { how: 'cat' };
    const entry = record(() => {
      const id = catId = target.id || (stillWaiting(item.ids).length ? makeAccount(target.name, target.type) : '');
      if (!id) return;
      name = acc(id).name;
      payee = nameChecks(item);
      filed = file(item, id, store);
      said.to = id; said.ids = filed;
      const asked = (S().auto || {}).ask; if (asked && filed.length) delete asked[item.gk];   // the person has said
      more = learnFrom(filed); if (more) said.ids = filed.concat(more.ids);
    }, { item: item.id, said });
    run.sub = null;
    if (!filed.length) { run.msg = stillWaiting(item.ids).length ? name + ' can’t be used for money coming in.' : 'That one was already done somewhere else.'; run.last = null; return paint(); }
    run.msg = '';
    const ordinary = ['income', 'expense'].indexOf(acc(catId).type) >= 0;   // a Bank Rule is only offered for those
    run.last = { text: payee + ' → ' + name + (more ? ', ' + more.text : ''), undo: !!more, payee, catId: ordinary && !remembered(filed[0], catId) ? catId : '', out: item.dir === 'out' };
    verify(filed, entry);
    paint();
  }
  // "Is this sales money?": the deposit stays a deposit, and the income is recorded the way Record income does it
  function sales(item, catId) {
    let filed = [];
    const said = { how: 'sales', to: catId };
    const entry = record(() => {
      const dep = L.sysAcc('deposits'), ts = stillWaiting(item.ids);
      ts.forEach(t => {
        t.categoryId = dep.id; delete t.why;
        const income = { id: L.uid(), seq: Date.now(), source: 'income', date: t.date, payee: t.payee, memo: t.memo || '', amount: t.amount, accountId: dep.id, categoryId: catId };
        const store = storeFor(item) || L.storeOf(t); if (store) income.store = store;
        S().txns.push(income);
      });
      filed = said.ids = ts.map(t => t.id);
    }, { item: item.id, said });
    run.sub = null; run.msg = '';
    run.last = filed.length ? { text: item.payee + ' → income, ' + acc(catId).name } : null;
    verify(filed, entry); paint();
  }
  const cardIds = item => (TL() ? TL().ticked(item.g.key, item.ids) : item.ids);
  function cardAnswer(item, to) {
    const ids = cardIds(item), leftOut = item.ids.filter(id => ids.indexOf(id) < 0);
    if (!ids.length) return;
    let n = 0, name = '';
    const said = { how: 'card', acct: item.g.acct, side: item.g.kind };
    record(() => {
      const id = to === 'new' ? makeAccount("Owner's Equity", 'equity') : to;
      delete S().cardPayLast;
      said.ids = stillWaiting(ids).map(t => t.id);
      const r = CP.answer(S(), ids, id, { leftOut });
      n = r.n; name = r.name; said.to = r.to;
    }, { item: item.id, said });
    if (TL()) TL().clear(item.g.key);
    run.sub = null;
    run.msg = n ? '' : 'That one was already done somewhere else.';
    run.last = n ? { text: n_(n, 'card payment') + ' → ' + name } : null;
    paint();
  }
  function skip(item) {
    item.ids.forEach(id => run.skipped.add(id));
    run.journal.push({ skip: item.ids.slice() });
    run.sub = null; run.msg = ''; run.last = null; paint();
  }
  // Nobody can look a check up, and a bank that prints no name ("On-Us Check") can leave hundreds: all of them can be left for later at once
  const checksLeft = () => queue(run.skipped).items.filter(i => i.kind === 'check');
  const skipChecksB = () => { const n = checksLeft().length; return n > 2 ? b('Skip all ' + n.toLocaleString('en-US') + ' checks for now', () => {
    const ids = checksLeft().flatMap(i => i.ids); ids.forEach(id => run.skipped.add(id)); run.journal.push({ skip: ids });
    run.sub = null; run.msg = ''; run.last = { text: n_(ids.length, 'check') + ' left for later' }; paint(); }, { cls: 'quiet wide' }) : ''; };
  function leaveOut(item) {
    const said = { how: 'out' };
    record(() => { said.ids = stillWaiting(item.ids).map(t => t.id); L.ignoreTxns(said.ids, true); const t = document.getElementById('toast'); if (t) t.hidden = true; }, { item: item.id, said });
    run.sub = null; run.msg = ''; run.last = { text: item.payee + ' left out (not counted)' }; paint();
  }
  function acceptAll() {
    const rows = sureItems().filter(i => !run.unticked.has(i.id));
    let filed = [];
    const said = { how: 'accept' };
    let more = null;
    const entry = record(() => { rows.forEach(item => { const s = suggest(item); if (s) filed = filed.concat(file(item, s.catId, storeFor(item))); }); more = learnFrom(filed); said.ids = more ? filed.concat(more.ids) : filed; }, { sure: true, said });
    run.sureDone = true; run.msg = '';
    run.last = filed.length ? { text: n_(filed.length, 'transaction') + ' accepted' + (more ? ', ' + more.text : ''), undo: !!more } : null;
    if (entry) verify(filed, entry);
    paint();
  }

  // ---------------- undo ----------------
  const clickSteps = () => run.journal.filter(e => !e.auto);
  function undoOne() {
    let i = run.journal.length - 1; while (i >= 0 && run.journal[i].auto) i--;
    if (i < 0) return;
    const e = run.journal.splice(i, 1)[0];
    forget(e);
    let kept = 0;
    if (e.skip) e.skip.forEach(id => run.skipped.delete(id));
    if (e.change) { kept = R.revert(S(), e.change).kept; L.save(); L.updateBadge(); L.render(); }
    if (e.sure) run.sureDone = false;
    run.sub = null; run.done = false; run.last = null;
    run.msg = kept ? 'Undone, except what was changed since.' : 'Undone.';
    paint();
  }
  function undoRun() {
    let kept = 0;
    run.journal.slice().reverse().forEach(e => { forget(e); if (e.change) kept += R.revert(S(), e.change).kept; });
    run.journal = []; run.skipped.clear(); run.done = true; run.undone = true; run.last = null;
    run.msg = kept ? 'Lines changed since then were left as they are.' : '';
    L.save(); L.updateBadge(); L.render(); paint();
  }
  // "Always do this": the same Bank Rule the Transactions page offers
  function always() {
    const x = run.last; if (!x || !x.catId) return;
    const match = L.suggestMatch(x.payee);
    const said = { how: 'rule', match };
    record(() => {
      const waiting = waitingTxns();
      S().rules.push({ id: L.uid(), match, sign: x.out ? 'out' : 'in', categoryId: x.catId, rename: '' }); L.applyRulesToUncat();
      said.ids = waiting.filter(t => !L.isUncat(t)).map(t => t.id);
    }, { said });
    run.last = null; run.msg = 'Bank Rule made for ' + match + '.'; paint();
  }

  // ---------------- the screens ----------------
  const dlg = document.createElement('dialog');
  dlg.id = 'db'; dlg.setAttribute('aria-labelledby', 'dbTitle');
  document.body.appendChild(dlg);
  let btns = [], shown = '', drawnAt = 0, drawnNet = '';
  const netNow = () => navigator.onLine + '|' + SV.saveOk();
  // every button is made here: what it does is kept beside it
  const b = (label, fn, o = {}) => `<button type="button" class="db-b${o.primary ? ' primary' : ''}${o.cls ? ' ' + o.cls : ''}" data-i="${btns.push(fn) - 1}"${o.k ? ` data-k="${o.k}" aria-keyshortcuts="${o.k === 'a' ? 'Enter A' : o.k.toUpperCase()}"` : ''}${o.attrs || ''}>${label}</button>`;
  const spin = text => `<p class="db-working" role="status"><span class="spin" aria-hidden="true"></span><span>${esc(text)}</span></p>`;
  const span = i => (i.first === i.last ? usDate(i.first) : usDate(i.first) + ' – ' + usDate(i.last));
  const accountNames = ids => ids.map(id => (acc(id) || {}).name).filter(Boolean).join(', ');
  const facts = i => `${n_(i.n, 'transaction')} · <b>${money(Math.abs(i.total))}</b> ${i.dir === 'out' ? 'out' : 'in'} · ${span(i)} · ${esc(accountNames(i.accounts))}`;
  const safeUrl = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
  const govOf = item => window.LedgerPayee.gov(item.payee);
  function about(item) {
    const g = govOf(item);
    if (g) return `<p class="db-about"><b>${esc(g.agency)}.</b> ${item.dir === 'in' ? 'Money received from it.' : esc(g.what) + '.'}</p>`;
    const web = (run.know[item.gk] || {}).web, kept = (S().payeeInfo || {})[C.normPayee(item.payee)];
    const what = (web && web.what) || (kept && kept.what) || '';
    const url = safeUrl((web && web.link && web.link.url) || (kept && kept.url));
    const title = (web && web.link && web.link.title) || (kept && kept.site) || url;
    return what || url ? `<p class="db-about">${esc(what)}${url ? ` <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>` : ''}</p>` : '';
  }
  const storeChips = item => {
    if (!needsStore(item)) return '';
    const now = storeFor(item);
    const chip = (id, label) => b(esc(label), () => { run.store[item.id] = id; paint(); }, { cls: 'chip', attrs: ` aria-pressed="${now === id}"` });
    return `<div class="db-stores" role="group" aria-label="Which store"><span>Which store?</span>${L.stores().map(s => chip(s.id, s.name)).join('')}${chip('', 'No store')}</div>`;
  };
  const skipB = item => b('Skip', () => skip(item), { k: 's', cls: 'quiet' });
  const undoB = () => (clickSteps().length ? b('Undo', undoOne, { k: 'u', cls: 'quiet' }) : '');
  const backB = () => b('Back', () => { run.sub = null; paint(); }, { cls: 'quiet' });
  // A name that looks like a person's is never searched by itself. The person can say it is a business: remembered, and looked up right away.
  const bizB = item => (webUp(ST.status) && classify(linesOf(item)[0]).kind === 'person' ? b('It’s a business: look it up', () => {
    const k = C.normPayee(item.payee); if (!k) return;
    (S().notPerson || (S().notPerson = {}))[k] = 1; L.save(); run.sub = null; lookOne(item);
  }, { cls: 'cat' }) : '');
  const lookB = item => (webUp(ST.status) && !classify(linesOf(item)[0]).skip ? b('Look up', () => lookOne(item), { k: 'l' }) : '');
  const pick = (type, extra) => { run.sub = Object.assign({}, extra, { type }); paint(); };
  const sub = (type, extra) => () => pick(type, extra);

  // ---- choosing a category, only ever by pressing it ----
  const ownerAccs = () => CP.ownerAccounts(S());
  const drawAcc = () => S().accounts.find(a => a.type === 'equity' && !a.archived && /draw|distribution/i.test(a.name));
  // a category the books may already have; if not, "Make a new category …?" first
  const wanted = (item, re, type, name) => () => {
    const a = S().accounts.find(x => x.type === type && !x.archived && !x.sys && re.test(x.name));
    if (a) choose(item, { id: a.id }); else pick('propose', { name, kind: type });
  };
  function usable(item) { const ts = linesOf(item); return id => ts.every(t => L.allowedCat(t, id)); }
  const catB = (item, a) => { const p = recallOf(item), n = p && (p.level === 'split' || govOf(item)) && p.counts.find(c => c[0] === a.id); return b(esc(a.name) + (n ? ` <small>${n_(n[1], 'time')} before</small>` : ''), () => choose(item, { id: a.id }), { cls: 'cat' }); };
  function likelyButtons(item, not) {
    const own = bankCheck(item), k = own ? {} : run.know[item.gk] || {}, p = recallOf(item), first = (p ? p.counts.map(c => c[0]) : []).concat([k.ai && k.ai.name, k.web && k.web.name].map(n => n && (accountNamed(n) || {}).id));
    const hit = M.lookup(own ? paidTo(item) : item.payee, ''); if (hit) first.push((accountNamed(hit.category) || {}).id);
    return R.likely({ item, accounts: S().accounts, txns: own ? L.live().filter(t => !C.isBankWording(t.payee)) : L.live(), first, ok: id => id !== not && usable(item)(id) }).map(id => catB(item, acc(id))).join('');
  }
  function otherButtons(item) {
    const out = item.dir === 'out';
    const personal = () => {
      if (out) return wanted(item, /draw|distribution/i, 'equity', "Owner's Draw")();
      const own = ownerAccs(); if (own.length === 1) choose(item, { id: own[0].id }); else if (own.length) pick('accounts', { ids: own.map(a => a.id), title: 'Which account is the money you put in?' }); else pick('propose', { name: "Owner's Equity", kind: 'equity' });
    };
    return b('More…', sub('more'), { cls: 'cat' }) + b('It’s personal', personal, { cls: 'cat' }) +
      b('Money moved between my accounts', sub('accounts', { title: 'Which of your accounts?' }), { cls: 'cat' }) +
      b('Leave it out', () => leaveOut(item), { cls: 'cat' });
  }
  const chooser = (item, not) => `<div class="db-grid">${likelyButtons(item, not)}</div><div class="db-grid other">${otherButtons(item)}</div>`;

  // ---- "Answer in my own words": one box, closed until asked for. It only ever brings back a suggestion to Accept or Decline ----
  const ownB = item => (run.own === item.id ? '' : b('Answer in my own words', () => {
    run.own = item.id; run.ownMsg = ''; paint();
    if (window.ledgerVoice) window.ledgerVoice().then(v => { if (run && v && !run.mic) { run.mic = true; paint(); } }).catch(() => {});
  }, { cls: 'quiet words' }));
  function ownBox(item) {
    if (run.own !== item.id) return '';
    const busy = run.asking === item.id;
    return `<div class="db-own"><textarea id="dbWords" rows="2" maxlength="300" aria-label="Your answer in your own words" placeholder="For example: this is the man who fixes our AC" enterkeyhint="send">${esc(run.words[item.id] || '')}</textarea>
      <div class="db-send">${run.mic ? b(rec ? 'Stop talking' : '🎤 Talk', () => talk(item), { attrs: ' aria-pressed="' + !!rec + '"' }) : ''}${b('Send', () => send(item), { primary: !run.got[item.id], cls: 'send', attrs: busy ? ' disabled' : '' })}</div>
      ${busy ? spin('Asking the AI…') : run.ownMsg ? `<p class="db-msg" role="status">${esc(run.ownMsg)}</p>` : ''}</div>`;
  }
  let rec = null;
  function hush() { if (rec) rec.cancel(); rec = null; }
  async function talk(item) {
    const r = run;
    try {
      if (rec) {
        const was = rec; rec = null; const w = await was.stop(), j = await SV.post('/api/ai/transcribe', { audio: w.b64 }), said = String(j.text || '').trim();
        if (run !== r) return;
        if (said) r.words[item.id] = ((r.words[item.id] || '') + ' ' + said).trim().slice(0, 300); else r.ownMsg = 'Nothing was heard. Try again, closer to the microphone.';
      } else {
        if (AI() && !(await AI().ready())) return;
        const got = await window.PCSpeech.record({ onAuto: () => { r.ownMsg = 'That is the 3-minute limit. Press "Stop talking".'; paint(); } });
        if (run !== r || r.own !== item.id || !dlg.open) return got.cancel();
        rec = got; r.ownMsg = '';
      }
    } catch (e) { rec = null; if (e.message !== 'cancelled') r.ownMsg = e.message; }
    paint();
  }
  // the choices the AI may answer with for this card
  function choices(item) {
    if (item.kind === 'cardq') {
      const g = item.g;
      if (g.kind === 'bank') return S().accounts.filter(x => CP.isBank(x) && !x.archived).concat(ownerAccs()).map(a => ({ id: a.id, name: a.name, type: a.type }));
      return CP.choices(S(), g).list.map(x => ({ id: x.id, name: x.label, type: (acc(x.id) || {}).type || { newcard: 'liability', draw: 'equity', company: 'asset' }[x.id] }));
    }
    const have = H().categoryList().filter(c => usable(item)(c.id));
    return have.concat(R.missing(S().accounts, item.dir === 'out' ? ['expense', 'equity', 'asset'] : ['income', 'equity']));
  }
  async function send(item) {
    const r = run, text = String(r.words[item.id] || '').trim().slice(0, 300);
    if (!text || r.asking) return;
    const say = m => { r.asking = ''; r.ownMsg = m; if (run === r) paint(); };
    delete r.got[item.id]; r.ownMsg = '';
    // "paid to Mike for AC repair" about a check: who it was is the name on it, the rest is what it was for
    let words = text;
    if (bankCheck(item) && window.LedgerCheckWords) {
      const s = window.LedgerCheckWords.read(text);
      if (s.payee) { r.paid[item.id] = s.payee; words = s.purpose; if (!words) { r.words[item.id] = ''; r.own = ''; r.sub = null; return paint(); } }
      r.told[item.id] = words;
    }
    // to skip or to leave out is not a category: understood here, and still only done on Accept
    if (item.kind !== 'cardq' && /\b(leave (it|this|them) out|skip( (it|this|them|that))?( for now)?)\b/i.test(text)) {
      r.got[item.id] = /leave/i.test(text) ? { leave: true } : { skip: true }; r.sub = null; return paint();
    }
    // the words name a category ("payroll", "not taxes, just payroll"): that one, without asking the AI. What was ruled out is not offered to it.
    const W = window.LedgerCheckWords, all = choices(item), cats = W ? W.allowed(words, all) : all, c0 = W && W.named(words, cats);
    r.asking = item.id; paint();
    try {
      if (!c0) {
      const st = await H().status();
      if (!navigator.onLine) return say('There is no internet connection. Your words are kept here. The buttons still work.');
      if (!(st && st.ok && st.hasText)) return say('The AI computer is off. Your words are kept here. The buttons still work.');
      if (AI() && !(await AI().ready())) return say('AI is turned off for this company. Your words are kept here. The buttons still work.');
      }
      const id = item.kind === 'cardq' ? item.ids[0] : (stillWaiting(item.ids)[0] || {}).id, t = S().txns.find(x => x.id === id);
      if (!t) return say('That one was already done somewhere else.');
      const res = c0 ? null : await ST.sayToAI(bankCheck(item) && paidTo(item) ? Object.assign({}, t, { payee: paidTo(item) }) : t, words, cats);
      const x = res && (res.results || [])[0], c = c0 || (x && cats.find(c => c.name === x.category));
      if (!c) return say('I didn’t understand that. Pick a button, or say it another way.');
      r.got[item.id] = { catId: c.id || '', name: c.name, type: c.type };
      r.asking = ''; if (run === r) { if (r.cur === item.id) r.sub = null; paint(); }
    } catch (e) { say(e.status ? 'The AI stopped: ' + e.message : 'The connection dropped. Your words are kept here. Try Send again.'); }
  }
  // "Got it": what was understood, on the same card, with Accept and Decline
  function gotScreen(item) {
    const g = run.got[item.id], them = item.n === 1 || (item.g && item.g.ids.length === 1) ? 'it' : 'them';
    const acct = g.catId && acc(g.catId), sales_ = item.kind === 'deposit' && acct && acct.type === 'income';
    const q = g.skip ? 'Skip this one for now?' : g.leave ? 'Leave ' + them + ' out (not counted)?' : item.kind === 'cardq' ? `Was it ${item.g.kind === 'bank' ? 'paid from ' : acc(g.catId) ? 'for ' : ''}<b>${esc(g.name)}</b>?`
      : sales_ ? `Record ${them} as income, <b>${esc(g.name)}</b>?` : g.catId ? `Put ${them} under <b>${esc(g.name)}</b>?` : `Make a new category <b>“${esc(g.name)}”</b> and put ${them} under it?`;
    const done = () => { delete run.got[item.id]; run.own = ''; };
    const yes = () => {
      done();
      if (g.skip) skip(item); else if (g.leave) leaveOut(item); else if (item.kind === 'cardq') cardAnswer(item, g.catId);
      else if (sales_) sales(item, g.catId); else choose(item, g.catId ? { id: g.catId } : { name: g.name, type: g.type });
    };
    const no = () => { delete run.got[item.id]; run.sub = item.kind === 'cardq' ? null : { type: 'choose' }; paint(); };
    return { title: item.kind === 'cardq' ? 'Card payment' : item.payee, body: (item.n ? `<p class="db-facts">${facts(item)}</p>` : '') + linesBox(item, { ticks: item.kind === 'cardq' }) + (g.skip || g.leave ? '' : storeChips(item)) + `<p class="db-q" role="status">Got it. ${q}</p>` + ownBox(item),
      foot: b('Accept', yes, { primary: true, k: 'a', attrs: item.kind === 'cardq' && !g.skip ? needs(item) : '' }) + b('Decline', no, { k: 'd' }) + skipB(item) + undoB() };
  }

  // ---- the parts of one screen: { title, body, foot } ----
  // an answer button of a card payment question: off while nothing is ticked
  const needs = item => ` data-tlneed="${esc(item.g.key)}"${cardIds(item).length ? '' : ' disabled'}`;
  // ---- the picture of a check ----
  const pics = {};   // line id -> the picture, once opened ('' = it could not be opened)
  function picOf(item) {
    const t = linesOf(item)[0]; if (!t || !t.att || !t.att.length || !window.ledgerPhotos) return null;
    const key = t.att[0].id || t.id;
    if (key in pics) return pics[key];
    pics[key] = undefined;
    window.ledgerPhotos.open(t.att.slice(0, 1)).then(p => { pics[key] = p[0] || ''; }, () => { pics[key] = ''; }).then(paint);
    return undefined;
  }
  function picBox(item) {
    const p = picOf(item);
    if (p === null) return '';
    if (p === undefined) return spin('Opening the picture…');
    if (!p) return '<p class="db-msg" role="status">The picture of this check could not be opened.</p>';
    return b(`<img src="${p}" alt="Picture of the check"><small>Tap to make it bigger</small>`, sub('zoom'), { cls: 'pic' });
  }

  // ---- checks that need a picture: one card for all of them ----
  const checkLines = () => queue(run.skipped).items.filter(i => i.kind === 'check').flatMap(linesOf);
  function picsScreen(item) {
    const K = CK(), P = K.state, list = checkLines(), need = list.filter(K.needs).length, ready = list.length - need;
    const title = need ? (need === 1 ? '1 check needs' : need.toLocaleString('en-US') + ' checks need') + ' a picture.' : 'Every check has its picture.';
    const body = (need ? '<p class="db-q">Upload the PDF bank statements and I’ll show you each check.</p>' : '') + K.statusHtml() + K.monthsHtml(list) +
      (need ? '<p class="db-note">Several at once is fine. You can also drop them here. Nothing is imported: I only take the check pictures.</p>' : '');
    if (P && P.busy) return { title, body, foot: b('Stop reading', () => K.stop(), { cls: 'wide' }) };
    const leave = () => {
      const ids = queue(run.skipped).items.filter(blindItem).flatMap(i => i.ids); K.clear();
      ids.forEach(id => run.skipped.add(id)); run.journal.push({ skip: ids });
      run.sub = null; run.msg = ''; run.last = { text: n_(ids.length, 'check') + ' left for later' }; paint();
    };
    const show = P && ready ? b('Show me the ' + (ready === 1 ? 'check' : ready.toLocaleString('en-US') + ' checks') + ' with pictures', () => { K.clear(); run.sub = null; paint(); }, { primary: true, cls: 'all' }) : '';
    return { title, body, foot: show + (need ? b('Upload PDF statements', () => K.choose('db'), { primary: !show, cls: 'all big' }) : '') +
      (P && P.again.length ? b('Try again', () => K.retry(), { cls: 'all' }) : '') +
      (need ? b('I know them: ask me without pictures', () => { K.noPics = true; K.clear(); run.sub = null; run.last = null; paint(); }, { cls: 'wide' }) + b('Leave the checks for now', leave, { cls: 'quiet wide' }) : '') +
      (!need && !show ? b('Carry on', () => { K.clear(); paint(); }, { primary: true, cls: 'all' }) : '') + undoB() };
  }

  function subScreen(item) {
    if (run.sub.type === 'zoom') return { title: item.checkNum ? 'Check ' + item.checkNum : 'The check', body: `<div class="db-zoom" tabindex="0"><img src="${picOf(item) || ''}" alt="Picture of the check, large"></div><p class="db-note">Slide the picture sideways to see all of it.</p>`, foot: b('Back', () => { run.sub = null; paint(); }, { primary: true }) };
    const s = run.sub, head = (item.n ? `<p class="db-facts"><b>${esc(item.payee)}</b> · ${facts(item)}</p>` : '') + linesBox(item, { ticks: item.kind === 'cardq' });
    if (s.type === 'choose') return { title: 'Where should it go?', body: head + storeChips(item) + chooser(item, s.not) + ownBox(item), foot: ownB(item) + skipB(item) + backB() };
    if (s.type === 'more') {
      const ok = usable(item);
      const groups = [['expense', 'Expenses'], ['income', 'Income'], ['liability', 'Cards and loans'], ['asset', 'Bank and assets'], ['equity', 'Owner’s money']]
        .map(([type, label]) => { const list = L.sortAccs(S().accounts.filter(a => a.type === type && !a.archived && !a.sys && ok(a.id))); return list.length ? `<h3>${label}</h3><div class="db-grid">${list.map(a => catB(item, a)).join('')}</div>` : ''; }).join('');
      return { title: 'All categories', body: head + storeChips(item) + groups, foot: skipB(item) + backB() };
    }
    if (s.type === 'accounts') {
      const list = (s.ids ? s.ids.map(acc) : L.sortAccs(L.registers())).filter(a => a && usable(item)(a.id));
      return { title: s.title || 'Which of your accounts?', body: head + (list.length ? `<div class="db-grid">${list.map(a => catB(item, a)).join('')}</div>` : '<p>There is no other account for this in these books.</p>'), foot: skipB(item) + backB() };
    }
    if (s.type === 'propose') {
      const name = s.name, type = s.kind;   // not s.type: that is the kind of screen
      return { title: 'Make a new category “' + name + '”?', body: head + '<p>These books don’t have one like it yet.</p>' + storeChips(item),
        foot: b('Yes', () => choose(item, { name, type }), { primary: true, k: 'a' }) + b('No', () => { run.sub = { type: 'choose' }; paint(); }, { k: 'd' }) + skipB(item) };
    }
    if (s.type === 'sales') {
      const incs = L.sortAccs(S().accounts.filter(a => a.type === 'income' && !a.archived && !a.sys));
      return { title: 'What kind of sales?', body: head + `<div class="db-grid">${incs.map(a => b(esc(a.name), () => sales(item, a.id), { cls: 'cat' })).join('')}</div>`, foot: backB() };
    }
    if (s.type === 'owner') return { title: 'Which account is the money you put in?', body: head + `<div class="db-grid">${ownerAccs().map(o => b(esc(o.name), () => cardAnswer(item, o.id), { cls: 'cat', attrs: needs(item) })).join('')}</div>`, foot: skipB(item) + backB() };
    run.sub = null; return cardScreen(item);
  }

  function payScreen(item) {
    const g = item.g, a = acc(g.acct) || {}, dates = g.dates[0] === g.dates[g.dates.length - 1] ? usDate(g.dates[0]) : usDate(g.dates[0]) + ' – ' + usDate(g.dates[g.dates.length - 1]);
    const note = 'Paying a card moves your own money. It is not income or an expense.';
    const top = why => `<p class="db-facts">${g.kind === 'bank' ? n_(g.ids.length, 'payment') + ' · ' : ''}<b>${money(g.total)}</b> · ${dates}</p>${why}${linesBox(item, { ticks: true })}`;
    const answerB = (label, to, primary) => b(label, () => cardAnswer(item, to), { cls: 'cat', primary, attrs: needs(item) });
    let buttons, title, body;
    if (g.kind === 'bank') {
      const banks = S().accounts.filter(x => CP.isBank(x) && !x.archived), own = ownerAccs();
      title = 'Which bank account did you pay ' + a.name + ' from?';
      buttons = banks.map(x => answerB(esc(x.name), x.id)).join('') +
        b('Another company’s bank account or my own money', () => { if (own.length > 1) { run.sub = { type: 'owner' }; paint(); } else cardAnswer(item, own.length ? own[0].id : 'new'); }, { cls: 'cat', attrs: needs(item) });
      body = top(`<p class="db-note">${note}</p>`) + `<div class="db-grid">${buttons}</div>`;
    } else {
      const c = CP.choices(S(), g);
      title = CP.title(S(), g);
      buttons = c.list.map((x, i) => answerB(esc(x.label), x.id, !i)).join('');
      body = top(`<p class="db-why">${esc(CP.why(S(), g))}</p>`) + `<div class="db-grid one">${buttons}</div>${c.warn ? `<p class="db-note db-warnline">${esc(c.warn)}</p>` : ''}<p class="db-note">${note}</p>`;
    }
    return { title, body, foot: skipB(item) + undoB() };
  }

  function cardScreen(item) {
    if (item.kind === 'pics') return picsScreen(item);
    if (run.got[item.id] && !run.sub) return gotScreen(item);
    if (run.sub) return subScreen(item);
    const x = item.kind === 'cardq' ? payScreen(item) : plainCard(item);
    if (run.looking !== item.id) { x.body += ownBox(item); x.foot += ownB(item); }
    return x;
  }
  function plainCard(item) {
    const head = `<p class="db-facts">${facts(item)}</p>${about(item)}${linesBox(item)}`;
    if (run.looking === item.id) return { title: item.payee, body: head + spin('Looking up this payee on the internet…'), foot: b('Stop', () => { run.looking = ''; ST.lookup.stop(); paint(); }) };
    const s = suggest(item), chips = storeChips(item);
    const accept = label => (s ? b(label || 'Accept', () => choose(item, s.catId ? { id: s.catId } : { name: s.name, type: s.isNew }), { primary: true, k: 'a' }) : '');
    const decline = b('Decline', sub('choose', { not: s && s.catId }), { k: 'd' });
    const why = s && s.why ? `<p class="db-note">${esc(s.why)}${s.conf !== 'high' ? ' (I’m not sure)' : ''}</p>` : s && s.conf !== 'high' ? '<p class="db-note">I’m not sure.</p>' : '';
    const tail = lookB(item) + skipB(item) + undoB();
    const cat = (label, fn) => b(label, fn, { cls: 'cat' });
    if (item.kind === 'deposit') {
      const incs = S().accounts.filter(a => a.type === 'income' && !a.archived && !a.sys), dep = L.sysAcc('deposits'), own = ownerAccs();
      return { title: 'Money came in: ' + item.payee, body: head + '<p class="db-q">Is this sales money?</p>' + chips +
        `<div class="db-grid">${incs.length ? cat('Yes, record it as income', () => { if (incs.length === 1) sales(item, incs[0].id); else { run.sub = { type: 'sales' }; paint(); } }) : ''}
        ${cat('Money moved from my other account', sub('accounts', { title: 'Which account did it come from?' }))}
        ${cat('Money I put in myself', () => { if (own.length === 1) choose(item, { id: own[0].id }); else if (own.length) pick('accounts', { ids: own.map(a => a.id), title: 'Which account is the money you put in?' }); else pick('propose', { name: "Owner's Equity", kind: 'equity' }); })}
        ${cat('Something else', sub('more'))}</div>
        <p class="db-note">Say “record it as income” only if you have not already recorded this money as income.</p>`,
        foot: b('Just a deposit (not income)', () => choose(item, { id: dep.id }), { primary: true, k: 'a' }) + tail };
    }
    if (item.kind === 'person') {
      const loans = S().accounts.filter(a => a.type === 'liability' && a.detail === 'loan' && !a.archived);
      return { title: 'Pay to ' + item.payee + ': what was it?', body: head + chips + (s ? `<p class="db-q">Put it under <b>${esc(s.name)}</b>?</p>${why}` : '') +
        `<div class="db-grid">${cat('A worker', wanted(item, /payroll|wages|salar|\blabou?r\b/i, 'expense', 'Payroll'))}
        ${cat('A contractor', wanted(item, /contract/i, 'expense', 'Contract Labor'))}
        ${cat('To me', wanted(item, /draw|distribution/i, 'equity', "Owner's Draw"))}
        ${cat('A loan', sub('accounts', { title: 'Which loan?', ids: loans.map(a => a.id) }))}
        ${cat('Something else', sub('choose'))}${bizB(item)}</div>`, foot: accept() + (s ? decline : '') + tail };
    }
    if (item.kind === 'tax') {
      const have = S().accounts.filter(a => (a.type === 'expense' || a.type === 'liability') && !a.archived && !a.sys && /\btax(es)?\b/i.test(a.name));
      const news = ['Payroll Taxes', 'Sales & Occupancy Tax Paid', 'Property Taxes'].filter(n => !R.sameName(S().accounts, n));
      // the person's past choice first, with how often
      const past = ((recallOf(item) || {}).counts || []).map(c => c[0]), at = a => { const i = past.indexOf(a.id); return i < 0 ? past.length : i; };
      have.sort((a, b) => at(a) - at(b));
      return { title: 'Which tax was this?', body: `<p class="db-facts"><b>${esc(item.payee)}</b></p>` + head + chips +
        (s ? `<p class="db-q">Put it under <b>${esc(s.name)}</b>?</p>${why}` : '') +
        `<div class="db-grid">${have.filter(a => usable(item)(a.id)).map(a => catB(item, a)).join('')}
        ${news.map(n => cat(esc(n) + ' <small>new</small>', () => pick('propose', { name: n, kind: 'expense' }))).join('')}
        ${cat('My own income tax', wanted(item, /draw|distribution/i, 'equity', "Owner's Draw"))}
        ${cat('Something else', sub('choose'))}</div>`, foot: accept(s && !s.catId ? 'Yes, make it' : '') + (s ? decline : '') + tail };
    }
    if (item.kind === 'check') {
      const t = linesOf(item)[0] || {}, read = t.checkRead || {}, name = bankCheck(item) ? paidTo(item) : '', pic = picBox(item);
      const paid = name ? `<p class="db-paid">Paid to <b>${esc(name)}</b>${read.memo ? ', memo “' + esc(read.memo) + '”' : ''}</p>` : pic || t.checkRead ? '<p class="db-paid">I couldn’t read who it was paid to.</p>' : '';
      const warn = read.warn ? `<p class="db-msg">${esc(read.warn)}</p>` : '';
      const num = item.checkNum || (window.LedgerCheckWords ? window.LedgerCheckWords.numberOf(t) : '');
      return { title: (num ? 'Check ' + num : item.payee) + ': what was it for?', body: pic + paid + warn + head + chips + (s ? `<p class="db-q">Put it under <b>${esc(s.name)}</b>?</p>${why}` : '') + chooser(item, s && s.catId),
        foot: accept(s && !s.catId ? 'Yes, make it' : '') + (s ? decline : '') + tail + skipChecksB() };
    }
    if (item.kind === 'transfer') {
      const list = L.sortAccs(L.registers()).filter(a => usable(item)(a.id));
      return { title: 'Money moved: ' + item.payee, body: head + '<p class="db-q">Which of your accounts was on the other side?</p>' + chips + `<div class="db-grid">${list.map(a => catB(item, a)).join('')}</div>` +
        `<div class="db-grid other">${cat('It was something else', sub('choose'))}</div>`, foot: tail };
    }
    if (item.kind === 'big') {
      const asset = S().accounts.find(a => a.type === 'asset' && a.detail !== 'bank' && !a.sys && !a.archived && /furnitur|equipment|fixed asset|improvement/i.test(a.name));
      const sa = s && s.catId ? acc(s.catId) : null;
      const rep = sa && sa.type === 'expense' ? sa : S().accounts.find(a => a.type === 'expense' && !a.archived && !a.sys && /repair|maintenance|suppl/i.test(a.name));
      return { title: 'A big purchase: ' + item.payee, body: head + '<p class="db-q">Is it a repair or supplies, or something that lasts for years?</p>' + why + chips,
        foot: (rep ? b('Repair or supplies <small>' + esc(rep.name) + '</small>', () => choose(item, { id: rep.id }), { primary: true, k: 'a' }) : '') +
          b('It lasts for years <small>furniture, TVs, a roof</small>', () => (asset ? choose(item, { id: asset.id }) : pick('propose', { name: 'Furniture & Equipment', kind: 'asset' }))) + decline + tail };
    }
    const p = recallOf(item);
    if (!s) return { title: item.payee, body: head + (p && p.level === 'split' ? `<p class="db-q">Where should it go this time?</p><p class="db-note">Before: ${esc(p.why)}.</p>` : '<p class="db-q">I’m not sure what this is. Where should it go?</p>') + chips + chooser(item), foot: tail };
    return { title: item.payee, body: head + chips + `<p class="db-q">${s.isNew ? 'Make a new category <b>“' + esc(s.name) + '”</b> and put ' + (item.n === 1 ? 'it' : 'them') + ' under it?' : 'Put ' + (item.n === 1 ? 'it' : 'them') + ' under <b>' + esc(s.name) + '</b>?'}</p>${why}`,
      foot: accept(s.isNew ? 'Yes, make it' : '') + (s.isNew ? b('No', () => { run.sub = { type: 'choose' }; paint(); }, { k: 'd' }) : decline) + tail };
  }

  // in the run that files sure ones by itself, this list holds the likely ones: an answer there is, but not a sure one
  const likely = x => { const s = suggest(x); return !x.kind && !!s && !!s.catId && s.conf !== 'low'; };
  const listed = x => !bankCheck(x) && (autoMode() ? likely(x) : sure(x));
  const sureItems = () => queue(run.skipped).items.filter(listed);
  function sureScreen(rows) {
    const ts = rows.flatMap(linesOf), ticked = rows.filter(i => !run.unticked.has(i.id)).length;
    const list = rows.map(item => {
      const s = suggest(item), on = !run.unticked.has(item.id);
      return `<li>${b('<span aria-hidden="true">✓</span>', () => { if (on) run.unticked.add(item.id); else run.unticked.delete(item.id); paint(); }, { cls: 'tick', attrs: ` role="checkbox" aria-checked="${on}" aria-label="${esc(item.payee)}, ${esc(s.name)}"` })}
        <div><p class="db-row"><b>${esc(item.payee)}</b> <span class="db-cat">${esc(s.name)}</span></p><p class="db-note">${n_(item.n, 'transaction')} · ${money(Math.abs(item.total))} · ${esc(s.why)}</p>${about(item)}${linesBox(item, { key: 'sure:' + item.id, closed: true })}${storeChips(item)}</div></li>`;
    }).join('');
    return { title: autoMode() ? n_(rows.length, 'likely one') : 'I’m sure about ' + n_(rows.length, 'payee'),
      body: `<p class="db-facts">${n_(ts.length, 'transaction')} · <b>${money(ts.reduce((a, t) => a + Math.abs(t.amount), 0))}</b>. Take the tick off any you want to look at yourself.</p><ul class="db-list">${list}</ul>`,
      foot: b(ticked === rows.length ? 'Accept all' : 'Accept ' + ticked + ' ticked', acceptAll, { primary: true, k: 'a', attrs: ticked ? '' : ' disabled' }) + b('Look one by one', () => { run.sureDone = true; run.oneByOne = true; paint(); }) + undoB() };
  }

  // the one month-end problem worth a line, from the month-end check
  function monthLine() {
    let r; try { r = H().monthCheck(ST.month); } catch (e) { return ''; }
    const x = r && r.items.slice(1).find(i => !i.ok && !i.info);
    return x ? `<div class="db-warn"><span>Month-end check: ${esc(x.title)}.</span>${b('Look', () => { close(); ST.tab = 'month'; L.go('ai'); })}</div>` : '';
  }
  function doneScreen() {
    const start = S().txns.filter(t => run.start.has(t.id)), open = new Set(waitingTxns().map(t => t.id));
    const left = start.filter(t => t.ignored && !t.matchOf).length, waiting = start.filter(t => open.has(t.id)).length;
    const sorted = start.length - left - waiting;
    const past = oddLine() + (hasDone() ? b('See what was done', () => { run.done = false; run.did = true; paint(); }, { cls: 'chip' }) : '');
    if (run.undone) return { title: 'Everything from this run is undone', body: '<p>Your books are as they were before.</p>', foot: b('Close', close, { primary: true, k: 'a' }) };
    if (!run.start.size) return { title: 'Nothing is waiting', body: '<p>Every transaction has a category.</p>' + past + monthLine(), foot: b('Close', close, { primary: true, k: 'a' }) };
    return { title: 'Done. ' + sorted.toLocaleString('en-US') + ' sorted, ' + waiting.toLocaleString('en-US') + ' skipped.',
      body: `<p class="db-facts">${n_(sorted, 'transaction')} ${sorted === 1 ? 'has' : 'have'} a category now${left ? ', ' + left + ' left out' : ''}.${waiting ? ' The skipped ones are on Transactions, and here next time.' : ''}</p>` + past + monthLine(),
      foot: b('See my profit and loss', () => { close(); L.go('reports', { tab: 'pl' }); }, { primary: true, k: 'a' }) +
        (run.journal.some(e => e.change) ? b('Undo everything from this run', undoRun, { cls: 'wide' }) : '') + undoB() + b('Close', close, { cls: 'quiet' }) };
  }

  // one quiet line when the past has an odd one out. It is never changed by itself.
  function oddLine() {
    const o = pastNow().odd()[0]; if (!o) return '';
    return `<div class="db-warn"><span>${n_(o.ids.length, 'past line')} for ${esc(o.payee)} ${o.ids.length === 1 ? 'looks' : 'look'} different from the other ${o.n - o.ids.length}.</span>${b('Show', () => {
      close(); Object.assign(viewState.register, { uncat: false, acct: 'all', q: o.payee, range: 'all', from: '', to: '' }); L.go('register'); })}</div>`;
  }
  // ---------------- "What was done" ----------------
  // What the person answered, newest first. A line is listed only while it still is where the answer put it.
  function youRows() {
    const by = new Map(S().txns.map(t => [t.id, t])), seen = new Set(), out = [];
    const added = entry => new Set(((entry.change.accounts || {}).items || []).filter(x => x.b === undefined).map(x => x.id));
    sitting.slice().reverse().forEach((entry, at) => {
      const said = entry.said; if (entry.file !== SV.current().file || !entry.change.txns) return;
      const after = new Map((entry.change.txns.items || []).map(x => [x.id, x.a]));
      const went = (t, to) => t.categoryId === to || (by.get(t.transferWith || t.matchOf) || {}).accountId === to;
      const holds = t => {
        if (said.how === 'out') return t.ignored && !t.matchOf;
        if (said.how === 'sales') return t.categoryId === (after.get(t.id) || {}).categoryId && (entry.change.txns.items || []).some(x => x.b === undefined && x.a.date === t.date && x.a.amount === t.amount && (by.get(x.id) || {}).categoryId === said.to);
        return went(t, said.to || (after.get(t.id) || {}).categoryId);
      };
      const rows = new Map();
      (said.ids || []).forEach(id => {
        const t = by.get(id); if (!t || seen.has(id) || !holds(t)) return;
        const to = said.to || (after.get(id) || {}).categoryId, k = said.how === 'accept' ? L.similarKey(t) + '|' + to : '';
        if (!rows.has(k)) rows.set(k, { id: 'you:' + at + ':' + k, entry, how: said.how, to, payee: t.payee, ids: [], n: 0, total: 0, first: t.date, last: t.date, made: added(entry).has(to) });
        const x = rows.get(k); seen.add(id); x.ids.push(id); x.n++; x.total += t.amount;
        if (t.date < x.first) x.first = t.date; if (t.date > x.last) x.last = t.date;
      });
      rows.forEach(x => out.push(Object.assign(x, { whole: rows.size === 1 })));
    });
    return out;
  }
  // The change that puts one answer back exactly, or null when something was changed since and that can't be promised.
  function backPlan(row) {
    const said = row.entry.said, ids = new Set(row.ids);
    let change = row.entry.change;
    if (!row.whole && row.how !== 'accept') return null;
    if (!row.whole) {   // one payee out of "Accept all": only its own lines, and what was noted about them
      S().txns.forEach(t => { if (ids.has(t.id)) { if (t.transferWith) ids.add(t.transferWith); if (t.matchOf) ids.add(t.matchOf); } });
      const part = (c, keep) => c && Object.assign({}, c, { items: c.items.filter(x => keep.has(x.id)) });
      const info = change.payeeInfo, key = C.normPayee(row.payee);
      change = { txns: part(change.txns, ids) };
      if (row.entry.change.aiLog) change.aiLog = part(row.entry.change.aiLog, ids);
      if (info && info.subs[key]) change.payeeInfo = Object.assign({}, info, { subs: { [key]: info.subs[key] } });
    }
    // the card message and the run's own notes move on with every answer: they may stay as they are now
    const rest = Object.assign({}, change); delete rest.cardPayLast; delete rest.auto;
    return [change, rest].find(c => {
      const trial = copy();
      if (R.revert(trial, c).kept) return false;
      if (said.how !== 'card') return true;
      // the card matching works by itself: if it would only do it again, "Put back" would be an empty promise
      const was = JSON.stringify(trial.txns.filter(t => ids.has(t.id))); CP.run(trial);
      return JSON.stringify(trial.txns.filter(t => ids.has(t.id))) === was;
    }) || null;
  }
  function putBackMine(row) {
    const plan = backPlan(row), ids = new Set(row.ids);
    if (!plan) { run.msg = 'Something was changed since, so this can’t be put back here.'; return paint(); }
    const asked = (((row.entry.change.auto || {}).subs || {}).ask || {}).b;
    R.revert(S(), plan);
    const last = S().cardPayLast;
    if (last && !plan.cardPayLast && row.entry.said.how === 'card') { ids.forEach(id => delete last.items[id]); if (!Object.keys(last.items).length) delete S().cardPayLast; }
    // a payee that was on "always ask" goes back on it
    if (asked && S().auto && !plan.auto) { const k = L.similarKey(S().txns.find(t => ids.has(t.id)) || {}); if (asked[k]) (S().auto.ask || (S().auto.ask = {}))[k] = asked[k]; }
    row.entry.said.ids = row.entry.said.ids.filter(id => !ids.has(id));
    if (row.whole) { forget(row.entry); const i = run.journal.indexOf(row.entry); if (i >= 0) run.journal.splice(i, 1); }
    PAST = null; run.last = null; L.save(); L.updateBadge(); L.render();
    run.msg = 'Put back. ' + (row.how === 'card' ? n_(row.n, 'card payment') : row.payee) + (row.n === 1 || row.how !== 'card' ? ' is' : ' are') + ' waiting for your answer again.';
    paint();
  }

  // the lines the run filed by itself that are still as it left them, by payee, newest first
  function didRows(mine = youRows()) {
    const last = (S().auto || {}).last; if (!last) return [];
    const by = new Map(S().txns.map(t => [t.id, t])), rows = new Map(), listed = new Set(mine.flatMap(x => x.ids));
    last.filed.slice().reverse().forEach(id => {
      const t = by.get(id); if (!t || !t.auto || listed.has(id)) return;
      const k = L.similarKey(t) + '|' + t.categoryId;
      if (!rows.has(k)) rows.set(k, { id: 'did:' + k, gk: L.similarKey(t), payee: t.payee, dir: t.amount < 0 ? 'out' : 'in', ids: [], n: 0, total: 0, why: t.auto.why, catId: t.categoryId, changed: t.categoryId !== t.auto.cat });
      const x = rows.get(k); x.ids.push(id); x.n++; x.total += t.amount; if (t.auto.ok) x.ok = (x.ok || 0) + 1;
    });
    return Array.from(rows.values());
  }
  // a matched line filed somewhere else lets go of its other side first (as on Transactions), or that money would be in neither place
  function unpair(t) {
    if (!t.transferWith) return;
    const other = S().txns.find(x => x.id === t.transferWith);
    if (other) { delete other.matchOf; other.ignored = false; }
    delete t.transferWith;
  }
  // a line goes back to how it was before the run; it is then asked about, never filed by itself again
  function putBack(row) {
    const last = S().auto.last, ids = new Set(row.ids);
    S().txns.forEach(t => { if (ids.has(t.id)) unpair(t); });
    last.changes.slice().reverse().forEach(c => { if (c.txns) R.revert(S(), { txns: Object.assign({}, c.txns, { items: c.txns.items.filter(x => ids.has(x.id)) }) }); });
    const no = S().auto.no || (S().auto.no = {}); ids.forEach(id => { no[id] = 1; });
    S().txns.forEach(t => { if (ids.has(t.id)) { delete t.auto; if (!L.isUncat(t)) { t.categoryId = L.defaultCat(t); delete t.why; } } });
    last.filed = last.filed.filter(id => !ids.has(id));
    (S().auto.ask || (S().auto.ask = {}))[row.gk] = 1;
    L.save(); L.updateBadge(); run.msg = row.payee + ' is put back. I will ask you about it.'; paint();
  }
  function change(row, catId) {
    const ids = new Set(row.ids);
    S().txns.forEach(t => { if (ids.has(t.id) && L.allowedCat(t, catId)) { if (t.categoryId !== catId) unpair(t); t.categoryId = catId; delete t.why; } });
    const info = (S().payeeInfo || {})[C.normPayee(row.payee)]; if (info) info.catId = catId;
    const more = learnFrom(Array.from(ids));
    PAST = null; run.sub = null; L.save(); L.updateBadge(); run.msg = row.payee + ' → ' + acc(catId).name + (more ? ', ' + more.text : '') + '. I will remember that.'; paint();
  }
  function undoAuto() {
    const last = S().auto.last;
    const no = S().auto.no || (S().auto.no = {}); last.filed.forEach(id => { no[id] = 1; });
    last.changes.slice().reverse().forEach(c => R.revert(S(), c));
    last.changes = []; last.filed = [];
    PAST = null; L.save(); L.updateBadge(); L.render(); run.msg = 'Everything from that run is undone.'; paint();
  }
  // is there anything to show? No button may ever open an empty page
  const hasDone = () => { const mine = youRows(); return !!(mine.length || didRows(mine).length); };
  // the lines behind a row, opened in place
  const linesB = row => {
    const on = run.shown.has(row.id);
    return b(on ? 'Hide the transactions' : 'Show the transactions', () => { if (on) run.shown.delete(row.id); else run.shown.add(row.id); paint(); },
      { cls: 'chip', attrs: ` aria-expanded="${on}" aria-label="${on ? 'Hide' : 'Show'} the transactions for ${esc(row.payee)}"` });
  };
  const linesList = row => {
    if (!run.shown.has(row.id)) return '';
    const ids = new Set(row.ids);
    return `<ul class="db-lines">${S().txns.filter(t => ids.has(t.id)).sort((a, b) => b.date.localeCompare(a.date)).map(t => {
      const words = t.origPayee || t.payee, memo = t.memo && t.memo !== words ? ' · ' + t.memo : '';
      return `<li><span>${usDate(t.date)}</span><span>${esc(words + memo)}</span><b>${money(Math.abs(t.amount))}${t.amount > 0 && row.how !== 'card' ? ' in' : ''}</b></li>`;
    }).join('')}</ul>`;
  };
  function youItem(row) {
    const name = id => (acc(id) || {}).name || '', said = row.entry.said;
    const head = row.how === 'card' ? n_(row.n, 'card payment') + ', ' + name(said.acct) : row.payee;
    const where = row.how === 'card' ? (said.side === 'bank' ? 'paid from ' : 'for ') + name(row.to)
      : row.how === 'out' ? 'Left out (not counted)' : row.how === 'sales' ? 'Income, ' + name(row.to) : name(row.to) + (row.made ? ' (new category)' : '');
    const note = [row.how === 'card' ? '' : n_(row.n, 'transaction'), money(Math.abs(row.total)), span(row), row.how === 'rule' ? 'Bank Rule made for ' + said.match : ''].filter(Boolean).join(' · ');
    return `<li><div><p class="db-row"><b>${esc(head)}</b> <span class="db-cat"><span aria-hidden="true">→ </span>${esc(where)}</span></p><p class="db-note">${esc(note)}</p>
      <div class="db-acts">${linesB(row)}${backPlan(row) ? b('Put back', () => putBackMine(row), { cls: 'chip', attrs: ` aria-label="Put back your answer for ${esc(row.payee)}"` }) : ''}</div>${linesList(row)}</div></li>`;
  }
  // "Looks right" on "Done by the AI" notes t.auto.ok: taken off first, so that putting a line back stays exact
  const unchecked = ids => { const set = new Set(ids); S().txns.forEach(t => { if (set.has(t.id) && t.auto) delete t.auto.ok; }); };
  function didScreen() {
    const mine = youRows(), rows = didRows(mine);
    if (run.sub && run.sub.type === 'change') {
      const row = rows.find(x => x.id === run.sub.row);
      if (row) {
        const ok = usable(row), list = L.sortAccs(S().accounts.filter(a => !a.archived && !a.sys && a.id !== row.catId && ok(a.id)));
        return { title: 'Where should ' + row.payee + ' go?', body: `<div class="db-grid">${list.map(a => b(esc(a.name), () => change(row, a.id), { cls: 'cat' })).join('')}</div>`, foot: b('Back', () => { run.sub = null; paint(); }, { cls: 'quiet' }) };
      }
    }
    const n = rows.reduce((a, x) => a + x.n, 0), learnt = ((S().auto || {}).last || {}).learned;
    const list = rows.map(row => `<li><div><p class="db-row"><b>${esc(row.payee)}</b> <span class="db-cat">${esc((acc(row.catId) || {}).name || '')}</span></p>
      <p class="db-note">${n_(row.n, 'transaction')} · ${money(Math.abs(row.total))} · ${esc(row.changed ? 'You changed this one' : row.why)}${!row.changed && row.ok === row.n ? ' · checked by you' : ''}</p>${govOf(row) ? about(row) : ''}
      <div class="db-acts">${linesB(row)}${b('Change', () => pick('change', { row: row.id }), { cls: 'chip', attrs: ` aria-label="Change the category of ${esc(row.payee)}"` })}${b('Put back', () => { unchecked(row.ids); putBack(row); }, { cls: 'chip', attrs: ` aria-label="Put ${esc(row.payee)} back"` })}</div>${linesList(row)}</div></li>`).join('');
    const yours = mine.length ? `<section aria-labelledby="dbYou"><h3 id="dbYou">You answered</h3><ul class="db-list">${mine.map(youItem).join('')}</ul></section>` : '';
    const theirs = rows.length ? `<section aria-labelledby="dbAI"><h3 id="dbAI">The AI did by itself</h3><p class="db-facts">${n_(n, 'transaction')} sorted by itself, newest first.${learnt ? ' I used ' + learnt.toLocaleString('en-US') + ' of your past transactions to learn.' : ''}</p><ul class="db-list">${list}</ul>${b('Undo this whole run', () => { unchecked(S().auto.last.filed); undoAuto(); }, { cls: 'wide' })}</section>` : '';
    return { title: 'What was done', body: (yours || theirs ? oddLine() + yours + theirs : '<p>Nothing is left on this list.</p>'), foot: b('See everything the AI did', () => { close(); if (window.ledgerDeskApp.acts.ahOpen) window.ledgerDeskApp.acts.ahOpen(); }) + b('Done', close, { primary: true }) };
  }

  function screen() {
    if (run.working) return { name: 'work', title: 'Working on your books', body: spin(run.working) + '<p class="db-note">You can stop any time. What you accept is saved.</p>', foot: b('Stop', close) };
    if (run.done) return Object.assign({ name: 'done' }, doneScreen());
    const q = queue(run.skipped);
    // files being read, or what was found in them: that card stays until the person has seen it
    const K = CK(), reading = !!(K && K.state && (K.state.busy || K.state.from === 'db'));
    if (run.did) return Object.assign({ name: 'did' }, didScreen());
    if (!run.sureDone && !run.sub && !reading) {
      const rows = q.items.filter(listed);
      if (rows.length) return Object.assign({ name: 'sure' }, sureScreen(rows));
    }
    let items = q.items.filter(asking);
    if (run.oneByOne) items = items.filter(i => sure(i)).concat(items.filter(i => !sure(i)));
    const blind = items.filter(blindItem);
    const picsItem = { id: 'checkpics', gk: 'checkpics', kind: 'pics', ids: blind.flatMap(i => i.ids), payee: '' };
    if (blind.length || reading) items = items.filter(i => !blindItem(i)).concat(picsItem);
    const all = q.pays.concat(items), item = reading ? picsItem : (run.cur && run.sub && all.find(i => i.id === run.cur)) || all[0];
    if (!item && q.items.length) return { name: 'work', title: 'Still sorting', body: spin('I am still sorting your new transactions.') + '<p class="db-note">Close this and I will say what needs you.</p>', foot: b('Close', close) };
    if (!item) { run.done = true; run.cur = ''; return Object.assign({ name: 'done' }, doneScreen()); }
    if (run.cur !== item.id) { run.cur = item.id; run.sub = null; run.ownMsg = ''; run.own = ''; hush(); }
    const x = cardScreen(item), many = autoMode() && !run.sub ? items.filter(likely) : [];
    if (many.length > 1) x.body += b('See the ' + many.length + ' likely ones together', () => { run.sureDone = false; paint(); }, { cls: 'chip' });
    return Object.assign({ name: 'card', left: all.length || 1, item: item.id, pics: item.kind === 'pics' }, x);
  }

  function draw() {
    btns = []; pastNow();
    const x = screen();
    const last = run.last && !run.working && x.name !== 'sure' ? `<div class="db-last"><span>${esc(run.last.text)}</span>${run.last.undo && clickSteps().length ? b('Undo', undoOne, { cls: 'chip', attrs: ' aria-label="Undo that answer and the ones that followed it"' }) : ''}${run.last.catId && !(S().rules || []).some(r => r.match.toLowerCase() === L.suggestMatch(run.last.payee).toLowerCase()) && !C.isBankWording(run.last.payee) ? b('Always do this', always, { cls: 'chip' }) : ''}</div>` : '';
    const notes = !run.working ? Object.values(run.notes).map(n => `<p class="db-note">${esc(n)}</p>`).join('') : '';
    const turnOn = !run.working && run.notes.ai && AI() && AI().use() === false ? b('Turn the AI on', async () => { if (await AI().ready()) work(); }, { cls: 'chip' }) : '';
    drawnNet = netNow();
    const net = !navigator.onLine ? 'No internet connection. What you accept is saved when it comes back, so keep this open until then.'
      : SV.saveOk() ? '' : 'Not saved yet. Trying to reach the server again, so keep this open.';
    const again = !run.working && !run.looking && run.failed && !run.done ? b('Try again', () => { if (!run.oneByOne) run.sureDone = false; work().catch(failed); paint(); }, { cls: 'chip' }) : '';
    const body = dlg.querySelector('.db-body'), y = body && body.scrollTop;
    const key = x.name + '|' + (x.item || '') + '|' + (run.sub ? run.sub.type : '') + (run.done ? 'd' : '');
    const same = key === shown;
    const focused = same && dlg.contains(document.activeElement) ? document.activeElement.dataset.i : undefined;
    const box = document.activeElement && document.activeElement.id === 'dbWords' && dlg.contains(document.activeElement) ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
    dlg.innerHTML = `<div class="db-top"><span>Do my books${x.name === 'card' ? ' · ' + x.left + ' to go' : ''}</span>${b(x.name === 'done' || x.name === 'did' ? 'Close' : 'Stop', close, { cls: 'quiet', attrs: ' data-top' })}</div>
      <div class="db-body">${net ? `<p class="db-msg" role="status">${net}</p>` : ''}${run.msg ? `<p class="db-msg" role="status">${esc(run.msg)}</p>` : ''}${last}<h2 id="dbTitle" tabindex="-1">${esc(x.title)}</h2>${x.body}${notes}${turnOn}${again}</div>
      <div class="db-foot">${x.foot}</div>`;
    dlg.dataset.screen = x.name; dlg.dataset.pics = x.pics ? '1' : '';
    if (!same) drawnAt = Date.now();
    shown = key;
    if (same) { dlg.querySelector('.db-body').scrollTop = y; const el = focused !== undefined && dlg.querySelector(`[data-i="${focused}"]`); (el || dlg.querySelector('#dbTitle')).focus({ preventScroll: true }); }
    else dlg.querySelector('#dbTitle').focus();
    const words = box && same && dlg.querySelector('#dbWords');
    if (words) { words.focus({ preventScroll: true }); words.setSelectionRange(box[0], box[1]); }
  }
  dlg.addEventListener('input', e => { if (e.target.id === 'dbWords' && run) run.words[run.own] = e.target.value; });
  // the phone's keyboard covers the bottom of the page: keep the window, and Send, above it
  function lift() {
    const v = window.visualViewport, typing = document.activeElement && document.activeElement.id === 'dbWords';
    const up = v && typing && v.height < innerHeight - 80;
    dlg.style.height = up ? v.height + 'px' : ''; dlg.style.marginTop = up ? v.offsetTop + 'px' : ''; dlg.style.marginBottom = up ? 'auto' : '';
    if (typing) { const s = dlg.querySelector('.db-b.send'); if (s) s.scrollIntoView({ block: 'nearest' }); }
  }
  if (window.visualViewport) { visualViewport.addEventListener('resize', lift); visualViewport.addEventListener('scroll', lift); }
  addEventListener('resize', lift);
  dlg.addEventListener('focusin', e => { if (e.target.id === 'dbWords') setTimeout(lift, 300); });
  dlg.addEventListener('focusout', e => { if (e.target.id === 'dbWords') setTimeout(lift, 100); });

  dlg.addEventListener('click', e => {
    const el = e.target.closest('[data-i]'); if (!el || el.disabled) return;
    if (e.detail > 1 && Date.now() - drawnAt < 350) return;   // the second click of a double click would land on the next card
    btns[el.dataset.i]();
  });
  // statements and check pictures can be dropped on the card; a file dropped anywhere else in this window does nothing
  const dropHere = () => dlg.dataset.pics === '1' && CK() && canEdit();
  dlg.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); dlg.classList.toggle('ckp-drop', !!dropHere()); });
  dlg.addEventListener('dragleave', e => { if (!dlg.contains(e.relatedTarget)) dlg.classList.remove('ckp-drop'); });
  dlg.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); dlg.classList.remove('ckp-drop'); if (dropHere()) CK().add(e.dataTransfer.files, 'db'); });
  if (window.LedgerCheckPics) window.LedgerCheckPics.watch(() => { if (run) paint(); });
  dlg.addEventListener('keydown', e => {
    e.stopPropagation();   // the pages behind have shortcuts of their own
    if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Escape') return;
    if (e.target.id === 'dbWords') {   // typing: letters are letters. Enter sends.
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); const s = dlg.querySelector('.db-b.send:not([disabled])'); if (s) s.click(); }
      return;
    }
    let k = e.key.toLowerCase();
    if (k === 'enter') { if (e.target.closest('button, a, summary, input')) return; k = 'a'; }
    if ('adlsu'.indexOf(k) < 0 || k.length !== 1) return;
    e.preventDefault();
    const el = !e.repeat && dlg.querySelector(`[data-k="${k}"]:not([disabled])`); if (el) el.click();
  });
  dlg.addEventListener('cancel', e => { e.preventDefault(); if (run && run.own && dlg.querySelector('#dbWords')) { hush(); run.own = ''; draw(); } else if (run && run.sub) { run.sub = null; draw(); } else close(); });
  dlg.addEventListener('close', () => { if (!dlg.open) stopWork(); });

  function stopWork() {
    gen++; hush();
    if (CK() && CK().state && CK().state.from === 'db') { CK().stop(); CK().clear(); }
    if (run && (run.working || run.looking) && ST.lookup) ST.lookup.stop();
    if (run) { run.working = ''; run.looking = ''; run.sub = null; run.asking = ''; }
    shown = '';
  }
  function close() {
    stopWork();
    if (dlg.open) dlg.close();
    L.updateBadge(); L.render();
  }
  function open(did) {
    if (!canEdit() || dlg.open) return;
    if (did && !hasDone()) { L.toast('There is nothing to show any more: it was undone or changed since.'); return L.render(); }
    if (!run || run.done || autoMode()) run = newRun();
    waitingTxns().forEach(t => run.start.add(t.id));
    run.msg = ''; run.last = null; run.did = !!did;
    pastNow();
    const known = (S().auto || {}).known;
    if (autoMode() && known) run.know = JSON.parse(JSON.stringify(known));
    dlg.showModal();
    if (did) return draw();
    if (!run.start.size) { run.done = true; return draw(); }
    // what it could do by itself is done already: straight to the first question
    if (autoMode()) { run.sureDone = true; H().status().then(paint, () => {}); return draw(); }
    work().catch(failed);
  }
  function failed(e) { if (!run) return; run.working = ''; run.failed = true; run.msg = 'Something went wrong: ' + e.message; paint(); }
  // another window or device saved while a card was open, or the connection came or went: show what is true now
  let seen = '';
  setInterval(() => {
    if (!dlg.open || !run) return;
    const turned = netNow() !== drawnNet;
    if (run.working || run.looking) { if (turned) draw(); return; }
    const now = waitingTxns().map(t => t.id).join(',');
    if (turned || (!run.done && seen && now !== seen)) draw();
    seen = now;
  }, 1500);
  // phones pause a page that is left: when it comes back, carry on. Nothing is filed without a click, so starting the work again is safe.
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (!dlg.open || !run) return;
    if (run.working && hiddenAt && Date.now() - hiddenAt > 60000 && Date.now() - run.at > 60000) { stopWork(); work().catch(failed); }
    paint();
  });
  addEventListener('online', () => { if (dlg.open && run && run.failed && !run.working) { run.msg = 'The internet is back. Press Try again.'; paint(); } });

  // ---------------- the buttons ----------------
  // shown only when something needs the person (and not while it is still sorting by itself)
  function button(where) {
    if (!canEdit()) return '';
    const n = api.busy() ? 0 : count(), did = !api.busy() && hasDone();
    const mine = n ? `<button type="button" class="btn primary db-open ${where || ''}" data-act="dbOpen">Do my books (${n}) <span>${n_(n, 'payee')} ${n === 1 ? 'needs' : 'need'} you</span></button>` : '';
    return mine + (did ? `<button type="button" class="btn db-did ${where || ''}" data-act="dbDid">See what was done</button>` : '');
  }
  ST.doBooksButton = button;
  acts.dbOpen = () => open();
  acts.dbDid = () => open(true);
  const baseReg = views.register;
  views.register = () => {
    const html = baseReg(), mine = button('db-reg'); if (!mine) return html;
    const i = html.indexOf(html.indexOf('<div class="ph-list">') >= 0 ? '<input type="search" id="fQ"' : '<div class="toolbar">\n');
    return i >= 0 ? html.slice(0, i) + mine + html.slice(i) : mine + html;
  };

  // ---------------- for the run that starts by itself (autobooks.js) ----------------
  // the lines of the card on screen, for "show me those" in the chat (chatlist.js)
  const current = () => {
    if (!run) return [];
    const q = queue(run.skipped), of = i => (i ? i.ids || (i.g && i.g.ids) || [] : []);
    if (dlg.dataset.screen === 'sure') return q.items.filter(listed).flatMap(of);
    return of(q.pays.concat(q.items).find(x => x.id === run.cur)).slice();
  };
  const api = window.LedgerDoBooks = { dlg, current, hasDone, busy: () => false, open, newRun, queue, count, waitingTxns, stillWaiting, linesOf, suggest, sure, autoMode, file, storeFor, listStep, needsAI, askAI, searchWeb, pastNow, classify, webUp, decide, recallOf, makeAccount, forgetPast: () => { PAST = null; }, redraw: () => paint() };

  const css = document.createElement('style');
  css.textContent = `
  .db-b.pic{display:block;width:100%;padding:6px;margin:0 0 10px;text-align:center}
  .db-b.pic img{display:block;width:100%;max-height:340px;object-fit:contain;border-radius:6px}
  .db-b.pic small{margin-top:4px}
  .db-paid{font-size:18px;margin:0 0 10px!important}
  .db-zoom{overflow:auto;border:1px solid var(--line);border-radius:8px}
  .db-zoom img{display:block;width:max(100%,900px)}
  .db-foot .db-b.all{flex:1 1 100%}
  .db-foot .db-b.big{min-height:60px;font-size:17px}
  .db-open{display:inline-flex;gap:12px;align-items:center;justify-content:center;min-height:52px;padding:10px 22px;font-size:16px;margin:0 0 12px}
  .db-open span{font-weight:400;font-size:13px;opacity:.85}
  .db-open.card{width:100%;margin:2px 0 10px}
  .db-open.db-reg{width:100%;max-width:420px}
  .db-did{min-height:44px;margin:0 0 12px 8px}.db-did.card{width:100%;margin:0 0 10px}
  .db-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
  .db-lines{list-style:none;margin:8px 0 0;padding:0;font-size:13px}
  .db-list .db-lines li{display:grid;grid-template-columns:auto 1fr auto;gap:10px;padding:6px 0;border-top:1px dashed var(--line)}
  .db-lines li>span:first-child{color:var(--muted)}
  .db-lines li>b{text-align:right;white-space:nowrap}
  .db-body section+section{margin-top:22px}
  dialog#db{border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);padding:0;width:min(640px,calc(100vw - 32px));height:min(760px,calc(100vh - 32px));height:min(760px,calc(100dvh - 32px));max-height:none;max-width:none;overflow:hidden}
  dialog#db,#dbPop{touch-action:manipulation}
  dialog#db[open]{display:flex;flex-direction:column}
  dialog#db::backdrop{background:rgba(0,0,0,.6)}
  .db-top{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 12px 8px 22px;border-bottom:1px solid var(--line);color:var(--muted);font-size:13px}
  .db-body{flex:1;min-height:0;overflow:auto;padding:18px 22px;font-size:15px;line-height:1.5;overflow-wrap:anywhere}
  .db-body h2{font-size:22px;margin:0 0 6px;text-wrap:balance}
  .db-body h2:focus{outline:none}
  .db-body h3{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin:16px 0 6px}
  .db-body p{margin:0 0 10px}
  .db-facts{color:var(--muted)}.db-facts b{color:var(--ink)}
  .db-about a{color:var(--accent)}
  .db-q{font-size:18px;margin:16px 0 8px!important}
  .db-note{font-size:13px;color:var(--muted)}
  .db-msg{background:var(--warn-soft);border-radius:8px;padding:8px 12px}
  .db-last{display:flex;gap:10px;align-items:center;justify-content:space-between;background:var(--accent-soft);border-radius:8px;padding:4px 6px 4px 12px;margin-bottom:14px;font-size:13px}
  .db-last span{padding:8px 0}
  .db-warn{display:flex;gap:10px;align-items:center;justify-content:space-between;background:var(--warn-soft);border-radius:8px;padding:8px 12px;margin-top:12px}
  .db-working{display:flex;gap:12px;align-items:center;font-size:17px;margin:28px 0!important}
  .db-b{min-height:48px;padding:10px 18px;border:1px solid var(--line);border-radius:10px;background:var(--panel-2);color:var(--ink);font-size:15px;cursor:pointer}
  .db-b:hover{border-color:var(--muted)}
  .db-b:focus-visible,#dbPop .db-b:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  .db-b.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink);font-weight:600}
  .db-b.quiet{background:none}
  .db-b:disabled{opacity:.5;cursor:default}
  .db-b small{display:block;font-size:12px;font-weight:400;opacity:.8}
  .db-b.chip{border-radius:24px;padding:8px 14px;font-size:13px;flex:none}
  .db-b.chip[aria-pressed=true]{border-color:var(--accent);background:var(--accent-soft)}
  .db-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px;margin:0 0 8px}
  .db-grid.other{margin-top:14px}
  .db-grid.one{grid-template-columns:1fr}
  .db-why{font-size:17px}
  .db-warnline{color:var(--warn)}
  .db-body:has(.tl input)+.db-foot .db-b.words{flex:2 1 200px}
  .db-grid .db-b{overflow-wrap:anywhere}
  .db-stores{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 12px}
  .db-list{list-style:none;margin:12px 0 0;padding:0}
  .db-list li{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid var(--line)}
  .db-list li>div{min-width:0;flex:1}
  .db-list p{margin:0 0 2px}
  .db-row{display:flex;gap:4px 12px;justify-content:space-between;flex-wrap:wrap}
  .db-cat{color:var(--accent);font-weight:600}
  .db-b.tick{width:48px;padding:0;flex:none;font-size:20px}
  .db-b.tick[aria-checked=true]{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
  .db-b.tick[aria-checked=false] span{visibility:hidden}
  .db-foot{display:flex;flex-wrap:wrap;gap:8px;padding:12px 22px;border-top:1px solid var(--line);background:var(--panel)}
  .db-foot .db-b{flex:1 1 120px}
  .db-foot .db-b.primary{flex:2 1 200px}
  .db-foot .db-b.wide{flex:2 1 260px}
  .db-foot .db-b.words{flex:1 1 100%;font-size:14px;border-style:dashed}
  .db-own{margin:14px 0 0}
  .db-own textarea{display:block;width:100%;box-sizing:border-box;min-height:64px;padding:10px 12px;font:inherit;font-size:16px;color:var(--ink);background:var(--panel-2);border:1px solid var(--line);border-radius:10px;resize:vertical}
  .db-own textarea:focus-visible{outline:3px solid var(--accent);outline-offset:1px}
  .db-send{display:flex;gap:8px;justify-content:flex-end;margin:8px 0}
  .db-send .db-b{min-width:120px}
  #dbPop{position:fixed;right:20px;bottom:calc(20px + max(env(safe-area-inset-bottom,0px),var(--host-bottom-inset,0px)));z-index:14;width:min(380px,calc(100vw - 24px));background:var(--panel);color:var(--ink);border:1px solid var(--accent);border-radius:14px;padding:16px;box-shadow:0 12px 40px rgba(0,0,0,.4)}
  #dbPop p{margin:0 0 12px;font-size:16px}
  #dbPop div{display:flex;gap:8px;flex-wrap:wrap}
  #dbPop .db-b.primary{flex:1}
  @media (max-width:760px){
    #dbPop{right:12px;bottom:calc(var(--nav-h,70px) + 10px)}
    dialog#db{width:100vw;height:100vh;height:100dvh;margin:0;border:0;border-radius:0}
    .db-top{padding-top:max(8px,env(safe-area-inset-top,0px));padding-left:16px}
    .db-body{padding:14px 16px}
    .db-foot{padding:10px 16px max(10px,env(safe-area-inset-bottom,0px),var(--host-bottom-inset,0px))}
    .db-grid{grid-template-columns:1fr 1fr}
    .db-grid.one{grid-template-columns:1fr}
    .db-why{font-size:15px}
  }
  @media (prefers-reduced-motion:reduce){dialog#db .spin{animation:none}}`;
  document.head.appendChild(css);
  if (['register', 'accounts', 'dashboard'].indexOf(L.view) >= 0) L.render();
})();
