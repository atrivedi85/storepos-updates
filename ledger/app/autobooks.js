/* "Sort new transactions by myself" (Dec 22 2026). Once the person has said yes (once per company and person), new transactions
   are sorted as soon as they arrive: card payments and transfers, Bank Rules, what was filed before, well-known businesses, and
   the AI or the internet when they are sure. Everything else is left for "Do my books". It never blocks the screen, everything
   it files is marked and listed, and the whole run can be undone. It uses the same steps as dobooks.js (no second copy).
   In the books: S.auto = { by: {person: yes/no}, seen: {line: 1}, known: {payee: answers}, ask: {payee: 1}, lock, last }. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, D = window.LedgerDoBooks, R = window.LedgerDoBooksRules, CP = window.LedgerCardPay;
  if (!L || !SV || !D || !R) return;
  const { views, viewState, esc } = L;
  const S = () => L.S, H = () => viewState.ai.h || {}, AI = () => window.LedgerAI;
  const canEdit = () => SV.current().role !== 'view';
  const box = () => S().auto || (S().auto = {});
  const n_ = (n, w) => n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
  const tab = (() => { try { let x = sessionStorage.getItem('ld-tab'); if (!x) sessionStorage.setItem('ld-tab', x = L.uid()); return x; } catch (e) { return L.uid(); } })();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const A = window.LedgerAutoBooks = { running: false, deferred: new Set(), retryEvery: 20000, webWait: 8000, saidOff: false };
  let gen = 0, total = 0, sorted = 0, learnedSaid = false, cur = null;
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
  // marks what a step filed, so it can be seen, changed and put back
  function mark(ids, why, src) {
    const last = box().last, set = new Set(ids);
    S().txns.forEach(t => { if (!set.has(t.id) || L.isUncat(t)) return; const say = (typeof why === 'function' ? why(t) : why) || ''; t.why = say; t.auto = { cat: t.categoryId, why: say, src, run: last.id }; last.filed.push(t.id); sorted++; });
  }
  function fileSure(r) {
    D.pastNow();
    const asked = box().ask || {}, no = box().no || {};
    // one record for all of them: copying and comparing the whole books once for each payee froze the page on big books
    rec(() => D.queue().items.forEach(item => {
      if (asked[item.gk] || !D.sure(item, r)) return;
      const s = D.suggest(item, r), ids = D.stillWaiting(item.ids).map(t => t.id).filter(id => !no[id]);
      if (ids.length) mark(D.file(Object.assign({}, item, { ids }), s.catId, D.storeFor(item) || '', r), s.why, s.from);
    }));
  }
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
      r.onBatch = async () => { while (editing() && on()) await sleep(500); if (!on()) return; fileSure(r); keep(r); beat(); L.save(); redraw(); bar(); };
      for (;;) {
        while (editing() && on()) await sleep(500);
        if (!on()) return;
        const ids = pending().map(t => t.id);
        if (!ids.length) break;
        if (!started) { started = true; fresh(); }
        total += ids.length; bar();
        const allowed = await AI().allowed();
        let st = null; try { st = await H().status(); } catch (e) { /* off */ }
        if (!on()) return;
        const learnt = D.pastNow().teaching; box().last.learned = learnt;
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
        D.listStep(r); fileSure(r); beat(); L.save(); redraw(); bar();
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
            fileSure(r); keep(r); beat(); L.save(); await sleep(A.webWait); if (!on()) return;
          }
          if (r.notes.web && !r.webNo) webDone = (A.webFails = (A.webFails || 0) + 1) > 6; else A.webFails = 0;
        }
        fileSure(r); keep(r);
        // what could not be asked about now is tried again when the computer is back
        const seen = box().seen || (box().seen = {});
        const later = new Set();
        D.queue().items.forEach(item => {
          const k = r.know[item.gk] || {};
          if (allowed.ai && D.needsAI(r, item)) { offAI = true; item.ids.forEach(id => later.add(id)); }
          else if (allowed.ai && allowed.web && !webDone && !k.web && !k.list && (item.kind === '' || item.kind === 'big') && !D.classify(D.linesOf(item)[0]).skip && !D.sure(item, r)) { offWeb = true; item.ids.forEach(id => later.add(id)); }
        });
        ids.forEach(id => { if (later.has(id)) A.deferred.add(id); else seen[id] = 1; });
        beat(); L.save(); redraw();
      }
      if (!started) return;
      tidy(); box().lock = null; L.save(); redraw();
      A.running = false; redraw(); finish(offAI, offWeb);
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
    el.innerHTML = `<span class="spin" aria-hidden="true"></span><p>Sorting your new transactions… ${Math.max(Math.min(sorted, total), total - open, 0).toLocaleString('en-US')} of ${total.toLocaleString('en-US')}</p>${button('stop', 'Stop')}`;
  }
  function finish(offAI, offWeb) {
    const need = D.count(), did = (((S().auto || {}).last || {}).filed || []).length, learnt = ((S().auto || {}).last || {}).learned;
    let text = need ? (sorted ? 'Sorted ' + n_(sorted, 'transaction') + '. ' : '') + n_(need, 'payee') + (need === 1 ? ' needs' : ' need') + ' your help.'
      : 'All sorted' + (sorted ? ': ' + n_(sorted, 'transaction') : '') + '.';
    if (sorted && learnt && !learnedSaid) { learnedSaid = true; text += ' I used ' + learnt.toLocaleString('en-US') + ' of your past transactions to learn.'; }
    if ((offAI || offWeb) && !A.saidOff) { A.saidOff = true; text += ' The ' + (offAI ? 'AI computer' : 'internet look-up') + ' is off right now. I will finish by myself when it is back.'; }
    bars.running = false; el.hidden = false; el.setAttribute('aria-live', 'polite');
    el.innerHTML = `<p>${esc(text)}</p><div>${need ? button('do', 'Do my books', ' primary') : ''}${did ? button('did', 'See what I did') : ''}${button('x', 'Close')}</div>`;
  }
  el.addEventListener('click', e => {
    const k = (e.target.closest('[data-a]') || {}).dataset; if (!k) return;
    if (k.a === 'stop') return stop();
    hideBar();
    if (k.a === 'do') D.open(); else if (k.a === 'did') D.open(true);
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
    if (A.deferred.size && Date.now() - checked > A.retryEvery) {
      checked = Date.now();
      let st = null; try { st = await H().status(); } catch (e) { /* off */ }
      if (st && st.ok && st.hasText && navigator.onLine) A.deferred.clear();
    }
    if (!A.running && !blocked() && pending().length) await run();
  }
  setInterval(() => { tick().catch(e => { A.running = false; hideBar(); console.warn('sorting', e.message); }); }, 1000);

  // ---------------- the switch in Company & Backup ----------------
  const was = L.afterRender.settings;
  L.afterRender.settings = () => {
    if (was) was();
    const main = document.getElementById('main'); if (!main || !canEdit()) return;
    const p = document.createElement('div'); p.className = 'panel'; p.id = 'autoBox'; p.style.marginTop = '16px';
    p.innerHTML = `<h2>Bookkeeping by itself</h2><label style="display:flex;gap:10px;align-items:flex-start"><input type="checkbox" class="check" id="autoUse"${D.autoMode() ? ' checked' : ''}> <span><b>Sort new transactions by myself</b><br><span class="small muted">New transactions are sorted when they arrive and you are only asked when it isn’t sure. Everything it files is marked, listed and can be undone.</span></span></label>`;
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
