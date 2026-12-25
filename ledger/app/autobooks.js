/* "Sort new transactions by myself" (Dec 22 2026). Once the person has said yes (once per company and person), new transactions
   are sorted as soon as they arrive: card payments and transfers, Bank Rules, what was filed before, well-known businesses, and
   businesses the internet look-up finds (the AI's own opinion never files). Only what cannot be told is left for "Do my books".
   It never blocks the screen, everything it files is marked and listed, and the whole run can be undone. It uses the same steps
   as dobooks.js (no second copy). It also learns at once: one answer for a payee and the other waiting lines follow (`learn`).
   Every line filed by the program has t.auto = { cat, why, src: 'web'|'past'|'list'|'rule'|'answer'|'bounce', at, run, conf: 'high'|'medium', big?, made? }.
   big = a purchase over $2,500; made = the category was made by the program in that run.
   In the books: S.auto = { by: {person: yes/no}, seen: {line: 1}, known: {payee: answers}, ask: {payee: 1}, lock, last, rule }. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, D = window.LedgerDoBooks, R = window.LedgerDoBooksRules, CP = window.LedgerCardPay;
  if (!L || !SV || !D || !R) return;
  const { C, views, viewState, esc } = L;
  const S = () => L.S, H = () => viewState.ai.h || {}, AI = () => window.LedgerAI;
  const canEdit = () => SV.current().role !== 'view';
  const box = () => S().auto || (S().auto = {});
  const n_ = (n, w) => n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
  const tab = (() => { try { let x = sessionStorage.getItem('ld-tab'); if (!x) sessionStorage.setItem('ld-tab', x = L.uid()); return x; } catch (e) { return L.uid(); } })();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const A = window.LedgerAutoBooks = { running: false, deferred: new Set(), retryEvery: 20000, webWait: 8000, saidOff: false };
  const RULE = 2;   // raised when the rule of what is filed changes: what was waiting is looked at once more
  let gen = 0, total = 0, sorted = 0, cur = null;
  D.busy = () => A.running;

  // lines that arrived and were not looked at yet
  function pending() {
    const seen = (S().auto || {}).seen || {};
    const fresh = D.waitingTxns().filter(t => !seen[t.id] && !A.deferred.has(t.id));
    if (!fresh.length) return fresh;
    const waits = CP.waiter(S());
    return fresh.filter(t => !waits(t));
  }
  // never under someone's hands: not while a window is open, lines are ticked or a box on the page is in use
  const editing = () => !document.getElementById('modal').hidden || viewState.register.sel.size > 0 ||
    (!!document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !/^(checkbox|radio|file|button)$/.test(document.activeElement.type) && !!document.activeElement.closest('#main') && !document.activeElement.closest('.ac'));
  const redraw = () => { L.updateBadge(); if (!editing() && ['accounts', 'dashboard', 'register'].indexOf(L.view) >= 0 && (!document.activeElement || document.activeElement === document.body)) L.render(); };
  const data = () => JSON.parse(JSON.stringify(Object.assign({}, S(), { auto: undefined })));

  // ---------------- one device at a time ----------------
  const held = () => { const k = (S().auto || {}).lock; return !!k && k.who !== tab && Date.now() - k.at < 90000; };
  const beat = () => { box().lock = { who: tab, at: Date.now() }; };
  async function take() {
    if (held()) return false;
    beat(); L.save(); await SV.flushed(); await sleep(50);   // another device saved first: its copy is taken, with its name on it
    return ((S().auto || {}).lock || {}).who === tab;
  }

  // ---------------- the run ----------------
  function rec(fn) {
    const before = data(); fn();
    const change = R.pack(R.diff(before, data()));
    if (change) box().last.changes.push(change);
    return change;
  }
  // the mark on a line the program filed (dobooks.js, the history page and the Transactions page read it)
  function stamp(t, why, src, runId, conf, made) {
    t.why = why; delete t.told;
    t.auto = { cat: t.categoryId, why, src, at: Date.now(), run: runId, conf: conf || 'high' };
    if (made) t.auto.made = true;
    if (t.amount < -R.BIG) t.auto.big = true;
  }
  // marks what a step filed, so it can be seen, changed and put back
  function mark(ids, why, src, conf, made) {
    const last = box().last, set = new Set(ids);
    S().txns.forEach(t => { if (!set.has(t.id) || L.isUncat(t)) return; stamp(t, (typeof why === 'function' ? why(t) : why) || '', src, last.id, conf, made); last.filed.push(t.id); sorted++; });
  }
  // files what needs no question (the owner's rule, see dobooks-rules.js `own`). In pieces, so a big pile never freezes the page.
  async function fileSure(r, on) {
    const todo = D.queue().items.filter(item => !(box().ask || {})[item.gk]);
    for (let i = 0; i < todo.length && on(); i += 40) {
      D.pastNow(); D.forgetPast();
      const no = box().no || {};
      // one record for many: copying and comparing the whole books once for each payee froze the page on big books
      rec(() => todo.slice(i, i + 40).forEach(item => {
        const left = new Set(D.stillWaiting(item.ids).map(t => t.id).filter(id => !no[id]));
        const by = new Map();   // lines of one payee can go different ways (by their size)
        D.linesOf(item).forEach(t => {
          if (!left.has(t.id)) return;
          const d = D.decide(item, t, r); if (!d) return;
          const k = (d.catId || d.name) + '|' + d.src + '|' + d.conf + '|' + d.why; let g = by.get(k); if (!g) by.set(k, g = { d, ids: [] }); g.ids.push(t.id);
        });
        by.forEach(({ d, ids }) => {
          const catId = d.catId || D.makeAccount(d.name, d.isNew);
          if (!d.catId) (r.made || (r.made = new Set())).add(catId);   // also the next payees that go there
          mark(D.file(Object.assign({}, item, { ids }), catId, D.storeFor(item) || '', r), d.why, d.src, d.conf, !!r.made && r.made.has(catId));
        });
      }));
      if (i + 40 < todo.length) { bar(); await sleep(0); }
    }
  }

  // ---------------- payments that bounced ----------------
  const bounceList = () => {
    const no = (S().auto || {}).no || {}, dep = (L.sysAcc('deposits') || {}).id;
    return R.bounces({ txns: S().txns, accounts: S().accounts, deposit: t => L.isUncat(t) || t.categoryId === dep, skip: t => !!no[t.id] || L.lockedOn(t.date) });
  };
  const BOUNCED = 'This payment bounced: the money came back, so it cancels it';
  // -> the ids it moved. say(t) puts the mark on each
  function fileBounces(say) {
    const moved = [];
    bounceList().forEach(x => {
      const t = S().txns.find(l => l.id === x.id); if (!t || !L.allowedCat(t, x.catId)) return;
      t.categoryId = x.catId; say(t); moved.push(t.id);
    });
    return moved;
  }
  function runBounces() { rec(() => { const last = box().last; fileBounces(t => { stamp(t, BOUNCED, 'bounce', last.id); last.filed.push(t.id); sorted++; }); }); }

  // ---------------- one answer, the rest follow ----------------
  const short = p => String(p || '').replace(/#\s*\w+|\b\d{3,}\b/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  const nameKey = t => {
    // a check goes by the name read on it (the bank's "On-Us Check" is nobody's name)
    if (C.isBankWording(t.payee) && t.checkRead && t.checkRead.payee) t = Object.assign({}, t, { payee: t.checkRead.payee, origPayee: '' });
    if (C.isBankWording(t.payee)) return '';
    const g = t.amount < 0 && window.LedgerPayee.gov(t.payee); if (g) return 'gov:' + g.agency + ':' + g.what;
    // without the card-payment grouping and the "bare word" groups of similarKey
    const k = L.similarKey(Object.assign({}, t, { categoryId: '' })); return k.indexOf('one:') === 0 || k.indexOf('cardpay:') === 0 ? '' : k;
  };
  /* The person has just answered these lines (Do my books, the chat, Transactions). The other waiting lines of the same payee go the
     same way, and payments that bounced follow their payment. Only for a person who said yes, and who may change the books.
     inStep: the caller saves and has its own Undo. Else a message with one Undo for all that followed is shown.
     -> null, or { n, ids, text } */
  A.learn = function (ids, opt = {}) {
    if (D.autoMode() !== true || !canEdit()) return null;
    const set = new Set(ids), answered = S().txns.filter(t => set.has(t.id) && !t.ignored && !L.isUncat(t) && t.source !== 'income' && t.source !== 'opening');
    if (!answered.length) return null;
    const now = Date.now();
    answered.forEach(t => { t.told = now; });
    const waits = CP.waiter(S()), dep = (L.sysAcc('deposits') || {}).id;
    const waiting = D.waitingTxns().filter(t => !L.isBankDeposit(t) && !waits(t) && !CP.isCardPay(t, L.acc(t.accountId)));
    const history = S().txns.filter(t => !t.ignored && !L.isUncat(t) && t.categoryId !== dep && R.weight(t));
    const groups = R.follow({ accounts: S().accounts, answered, waiting, history, key: nameKey });
    const moved = new Map(), at = new Map(S().txns.map(t => [t.id, t])), runId = 'a' + L.uid();
    const touch = t => { if (!moved.has(t.id)) moved.set(t.id, JSON.parse(JSON.stringify(t))); };
    const said = [];
    groups.forEach(g => {
      const to = L.acc(g.catId), store = (at.get(g.from[0]) || {}).store;
      let n = 0;
      g.ids.forEach(id => {
        const t = at.get(id); if (!t || !L.allowedCat(t, g.catId)) return;
        touch(t); t.categoryId = g.catId; if (store && !L.storeOf(t)) t.store = store;
        if (C.isBankWording(t.payee) && t.checkRead && t.checkRead.payee && viewState.ai.nameCheck) viewState.ai.nameCheck(t, t.checkRead);
        stamp(t, 'You put this payee under ' + to.name, 'answer', runId); n++;
      });
      const asked = (S().auto || {}).ask; if (asked) delete asked[L.similarKey(at.get(g.ids[0]))];
      if (n) said.push('and ' + n.toLocaleString('en-US') + ' more ' + short(g.payee) + (at.get(g.ids[0]).amount < 0 ? ' payment' : ' line') + (n === 1 ? '' : 's') + ' → ' + to.name);
    });
    fileBounces(t => { touch(t); stamp(t, BOUNCED, 'bounce', runId); });
    D.forgetPast();
    const n = moved.size, out = n ? { n, ids: Array.from(moved.keys()), text: said.join(', ') || 'and the ' + (n === 1 ? 'payment that came back cancels it' : n + ' payments that came back cancel them') } : null;
    if (opt.inStep) return out;
    L.save(); L.updateBadge();
    if (out) {
      const after = new Map(out.ids.map(id => [id, JSON.stringify(at.get(id))]));
      L.toast(out.text.replace(/^and/, 'And') + '.', 'Undo', () => {
        let kept = 0;
        S().txns.forEach(t => {
          if (!moved.has(t.id)) return;
          if (JSON.stringify(t) !== after.get(t.id)) { kept++; return; }   // changed again since: left alone
          const was = moved.get(t.id);   // taken before the line is emptied: its id goes too
          Object.keys(t).forEach(k => delete t[k]); Object.assign(t, was);
        });
        D.forgetPast(); L.save(); L.updateBadge(); L.render();
        L.toast(kept ? 'Undone, except what was changed since.' : 'Undone. They are waiting again.');
      });
    }
    return out;
  };

  // is this card's payee still being looked up? Then it is not a question yet
  A.unsettled = item => {
    if (!A.running) return false;
    const seen = (S().auto || {}).seen || {};
    return (item.ids || []).some(id => !seen[id] && !A.deferred.has(id));
  };

  // notes nobody needs any more: answers for payees that are no longer waiting, and marks on lines that were deleted
  function tidy() {
    const b = box(), waiting = new Set(D.queue().items.map(i => i.gk)), lines = new Set(S().txns.map(t => t.id));
    Object.keys(b.known || {}).forEach(k => { if (!waiting.has(k)) delete b.known[k]; });
    [b.seen, b.no].forEach(m => Object.keys(m || {}).forEach(id => { if (!lines.has(id)) delete m[id]; }));
  }
  function keep(r) {
    const known = box().known || (box().known = {});
    Object.keys(r.know).forEach(k => { const x = r.know[k]; if (x.ai || x.web || x.list) known[k] = x; });
  }
  async function run() {
    if (A.running) return;
    const me = ++gen, mine = () => me === gen, on = () => mine() && D.autoMode() === true;   // the yes can be taken back while it runs
    A.running = true; total = 0; sorted = 0;
    try {
      if (!(await take())) return;
      const r = D.newRun(); r.auto = true; r.quiet = true; r.sureDone = true;
      r.know = JSON.parse(JSON.stringify(box().known || {})); cur = r;
      const fresh = () => { box().last = { id: L.uid(), at: Date.now(), changes: [], filed: [], learned: 0 }; };
      let started = false, offAI = false, offWeb = false;
      r.onStep = () => bar(); r.keep = change => box().last.changes.push(R.pack(change));
      r.onBatch = async () => { while (editing() && on()) await sleep(500); if (!on()) return; await fileSure(r, on); keep(r); beat(); L.save(); redraw(); bar(); };
      for (;;) {
        while (editing() && on()) await sleep(500);
        if (!on()) return;
        const ids = pending().map(t => t.id);
        if (!ids.length && (started || !bounceList().length)) break;
        if (!started) { started = true; fresh(); }
        total += ids.length; bar();
        const allowed = await AI().allowed();
        let st = null; try { st = await H().status(); } catch (e) { /* off */ }
        if (!on()) return;
        box().last.learned = D.pastNow().teaching;
        rec(() => { L.matchTransfers(); });
        const set = new Set(ids), asked = box().ask || {};
        const ruled = [];
        rec(() => {
          // only the person's own Bank Rules file here. What was filed before is judged by fileSure, which keeps the always-ask
          // list; "same as last time for these two words" would file a person, a deposit or owner's money from one line.
          const memo = L.memorized(), waits = CP.waiter(S());
          D.waitingTxns().forEach(t => {
            if (!set.has(t.id) || waits(t) || asked[L.similarKey(t)]) return;
            const trial = Object.assign({}, t), how = L.autoCategorize(trial, memo);
            if (how !== 'rule') return;
            Object.keys(t).forEach(k => { if (!(k in trial)) delete t[k]; }); Object.assign(t, trial); ruled.push(t.id);
          });
          mark(ruled, t => t.why, 'rule');
        });
        D.listStep(r); await fileSure(r, on); if (!on()) return; runBounces(); beat(); L.save(); redraw(); bar();
        // the AI, then the internet, for what is left
        const aiUp = !!(allowed.ai && st && st.ok && st.hasText && navigator.onLine);
        if (aiUp) { r.notes = {}; r.failed = false; await D.askAI(st, on, r); }
        if (!on()) return;
        const webUp = !!(aiUp && allowed.web && D.webUp(st));
        let webDone = webUp;
        if (webUp) {
          // it can break off (another look-up still open after a reload, the search site or the Mac busy): tried again, not given up on
          for (let i = 0; ; i++) {
            delete r.notes.web; r.failed = false;
            await D.searchWeb(st, on, r); if (!on()) return;
            if (!r.notes.web || r.webNo || i === 3) break;
            await fileSure(r, on); keep(r); beat(); L.save(); await sleep(A.webWait); if (!on()) return;
          }
          if (r.notes.web && !r.webNo) webDone = (A.webFails = (A.webFails || 0) + 1) > 6; else A.webFails = 0;
        }
        await fileSure(r, on); if (!on()) return; runBounces(); keep(r);
        // what could not be asked about now is tried again when the computer is back
        const seen = box().seen || (box().seen = {});
        const later = new Set();
        D.queue().items.forEach(item => {
          const k = r.know[item.gk] || {}, p = D.recallOf(item);
          if (allowed.ai && D.needsAI(r, item)) { offAI = true; item.ids.forEach(id => later.add(id)); }
          else if (allowed.ai && allowed.web && !webDone && !k.web && !k.list && (item.kind === '' || item.kind === 'big') && !D.classify(D.linesOf(item)[0]).skip && (!p || p.level === 'medium')) { offWeb = true; item.ids.forEach(id => later.add(id)); }
        });
        ids.forEach(id => { if (later.has(id)) A.deferred.add(id); else seen[id] = 1; });
        beat(); L.save(); redraw();
      }
      if (!started) return;
      tidy(); box().lock = null; L.save(); redraw();
      A.running = false; redraw(); D.redraw(); finish(offAI, offWeb);
    } finally {
      if (mine()) { A.running = false; if (((S().auto || {}).lock || {}).who === tab) { box().lock = null; L.save(); } if (bars.running) hideBar(); }
    }
  }
  // Stop: what is left becomes a question for "Do my books"
  function stop() {
    gen++; A.running = false;
    if (viewState.ai.lookup) viewState.ai.lookup.stop();
    const seen = box().seen || (box().seen = {});
    D.waitingTxns().forEach(t => { seen[t.id] = 1; });
    box().lock = null; L.save(); redraw(); finish(false, false);
  }

  // ---------------- the quiet line ----------------
  const el = document.createElement('div'); el.id = 'autoBar'; el.hidden = true; el.setAttribute('role', 'status');
  document.body.appendChild(el);
  const bars = { running: false };
  const hideBar = () => { el.hidden = true; bars.running = false; };
  const button = (k, label, cls) => `<button type="button" class="db-b${cls || ''}" data-a="${k}">${label}</button>`;
  function bar() {
    if (!A.running) return;
    // how many have been looked at: everything but the lines still waiting for the AI's answer
    const open = cur ? D.queue().items.reduce((n, x) => n + (D.needsAI(cur, x) ? x.n : 0), 0) : total;
    bars.running = true; el.hidden = false; el.setAttribute('aria-live', 'off');
    const doing = cur && cur.working ? cur.working : '';
    el.innerHTML = `<span class="spin" aria-hidden="true"></span><p>Sorting your new transactions… ${Math.max(Math.min(sorted, total), total - open, 0).toLocaleString('en-US')} of ${total.toLocaleString('en-US')}${doing ? `<br><span class="small muted">${esc(doing)}</span>` : ''}</p>${button('stop', 'Stop')}`;
  }
  function finish(offAI, offWeb) {
    const need = D.count(), did = D.hasDone();
    let text = (sorted ? 'I sorted ' + sorted.toLocaleString('en-US') + ' by myself. ' : '') + (need ? need.toLocaleString('en-US') + (need === 1 ? ' needs' : ' need') + ' you.' : 'Nothing needs you.');
    if ((offAI || offWeb) && !A.saidOff) { A.saidOff = true; text += ' The ' + (offAI ? 'AI computer' : 'internet look-up') + ' is off right now. I will finish by myself when it is back.'; }
    bars.running = false; el.hidden = false; el.setAttribute('aria-live', 'polite');
    el.innerHTML = `<p>${esc(text)}</p><div>${need ? button('do', 'Do my books', ' primary') : ''}${did ? button('did', 'See what was done') : ''}${button('x', 'Close')}</div>`;
  }
  el.addEventListener('click', e => {
    const k = (e.target.closest('[data-a]') || {}).dataset; if (!k) return;
    if (k.a === 'stop') return stop();
    hideBar();
    if (k.a === 'do') D.open(); else if (k.a === 'did') { if (L.acts.ahOpen) L.acts.ahOpen(); else D.open(true); }   // the page "Done by the AI" (aihistory.js)
  });

  // ---------------- asked once ----------------
  let ask = null, lastInput = 0;
  ['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, e => { if (!ask || !ask.contains(e.target)) lastInput = Date.now(); }, true));
  const blocked = () => !!document.querySelector('dialog[open], #ncBox, .shell.nav-open') || !document.getElementById('modal').hidden;
  const hideAsk = () => { if (ask) { ask.remove(); ask = null; } };
  function question() {
    ask = document.createElement('div'); ask.id = 'dbPop'; ask.setAttribute('role', 'dialog'); ask.setAttribute('aria-label', 'Sort new transactions by myself');
    ask.innerHTML = `<p aria-live="polite"><b>From now on, sort new transactions by myself and only ask when I’m not sure?</b></p><div><button type="button" class="db-b primary" data-p="yes">Yes, do it by yourself</button><button type="button" class="db-b" data-p="no">No, show me first</button></div>`;
    ask.addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) answer(b.dataset.p === 'yes'); });
    document.body.appendChild(ask);
  }
  async function answer(yes) {
    hideAsk();
    set(yes);
    if (!yes) return;
    // the two questions about the AI computer and the internet, each asked once
    const a = await AI().allowed();
    if (!a.askedAi) await AI().ready();
    const now = await AI().allowed();
    let st = null; try { st = await H().status(); } catch (e) { /* off */ }
    if (now.ai && !now.askedWeb && D.webUp(st)) await AI().lookupReady();
    A.asking = false; tick();
  }
  function set(yes) {
    const b = box(); (b.by || (b.by = {}))[SV.me.username] = yes;
    if (yes) A.asking = true;
    L.save(); redraw();
  }
  A.set = set;

  // ---------------- when to start ----------------
  let checked = Date.now();
  async function tick() {
    if (!canEdit() || document.hidden || !window.ledgerDesk || !window.ledgerDesk.ready) return hideAsk();
    const mode = D.autoMode();
    if (mode === undefined) {
      const home = ['accounts', 'dashboard', 'register', 'import'].indexOf(L.view) >= 0;
      const quiet = home && !blocked() && !editing() && Date.now() - lastInput > 1500 && !viewState.import.pending;
      if (ask) { if (!home || blocked()) hideAsk(); return; }
      if (quiet && pending().length) question();
      return;
    }
    hideAsk();
    if (!mode || A.running || A.asking || D.dlg.open || held()) return;
    // the rule of what is filed changed: what was looked at under the old one is looked at once more (nothing found before is searched again)
    if ((box().rule || 0) < RULE) { box().rule = RULE; delete box().seen; A.deferred.clear(); L.save(); }
    if (A.deferred.size && Date.now() - checked > A.retryEvery) {
      checked = Date.now();
      let st = null; try { st = await H().status(); } catch (e) { /* off */ }
      if (st && st.ok && st.hasText && navigator.onLine) A.deferred.clear();
    }
    if (!A.running && !blocked() && (pending().length || bounceList().length)) await run();
  }
  setInterval(() => { tick().catch(e => { A.running = false; hideBar(); console.warn('sorting', e.message); }); }, 1000);

  // ---------------- the switch in Company & Backup ----------------
  const was = L.afterRender.settings;
  L.afterRender.settings = () => {
    if (was) was();
    const main = document.getElementById('main'); if (!main || !canEdit()) return;
    const p = document.createElement('div'); p.className = 'panel'; p.id = 'autoBox'; p.style.marginTop = '16px';
    p.innerHTML = `<h2>Bookkeeping by itself</h2><label style="display:flex;gap:10px;align-items:flex-start"><input type="checkbox" class="check" id="autoUse"${D.autoMode() ? ' checked' : ''}> <span><b>Sort new transactions by myself</b><br><span class="small muted">New transactions are sorted when they arrive and you are only asked about what it cannot tell. Everything it files is marked, listed and can be undone.</span></span></label>`;
    main.appendChild(p);
    p.querySelector('#autoUse').onchange = e => { if (e.target.checked) { A.deferred.clear(); answer(true); } else { set(false); gen++; A.running = false; if (viewState.ai.lookup) viewState.ai.lookup.stop(); box().lock = null; L.save(); hideBar(); } };
  };

  const css = document.createElement('style');
  css.textContent = `
  #autoBar{position:fixed;left:20px;bottom:calc(20px + max(env(safe-area-inset-bottom,0px),var(--host-bottom-inset,0px)));z-index:13;display:flex;gap:10px;align-items:center;flex-wrap:wrap;max-width:min(520px,calc(100vw - 24px));background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:14px;padding:10px 14px;box-shadow:0 8px 28px rgba(0,0,0,.35);font-size:14px;touch-action:manipulation}
  #autoBar[hidden]{display:none}
  #autoBar p{margin:0;flex:1 1 180px}
  #autoBar div{display:flex;gap:8px;flex-wrap:wrap}
  #autoBar .db-b{min-height:44px;padding:8px 14px;font-size:14px}
  @media (max-width:760px){body:has(#main .ac) #autoBar{bottom:auto!important;top:calc(66px + max(env(safe-area-inset-top,0px),var(--host-top-inset,0px)))}#autoBar{left:12px;right:12px;max-width:none;bottom:calc(var(--nav-h,70px) + 8px)}
    body:has(#autoBar:not([hidden])) .toast{bottom:calc(var(--nav-h,70px) + 160px)}}`;
  document.head.appendChild(css);
})();
