/* The "Done by the AI" page (Dec 23 2026): everything the program filed by itself, to go back over. What is worth a look first,
   then by category and payee. "Looks right" marks lines checked (t.auto.ok) and never changes a category; "Change" moves a
   payee's lines and is remembered; "Put back" makes them a question again. Every step has an exact Undo. No AI is asked.
   The rules are in aihistory-rules.js. Loaded by bridge.js after the chat files, so typed words reach it first. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, H = window.LedgerAIHistoryRules, R = window.LedgerDoBooksRules;
  if (!L || !SV || !H || !R) return;
  const { C, M, views, acts, afterRender, esc, money, usDate, acc } = L;
  const ST = L.viewState.ai, S = () => L.S;
  const PAGE = 50, MORE = 100;
  const canEdit = () => SV.current().role !== 'view';
  const n_ = (n, w) => n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
  const copy = () => JSON.parse(JSON.stringify(S()));
  const blank = () => ({ period: 'all', cat: '', q: '', open: false, limit: PAGE, change: '', err: '' });
  let st = blank(), undos = [], msg = '', from = 'register', model = null;

  const options = () => ({ key: t => { const k = L.similarKey(t); return k.indexOf('one:') ? k : 'n:' + String(t.payee).toUpperCase() + (t.amount < 0 ? '|o' : '|i'); },
    norm: C.normPayee, uncat: L.isUncat, today: L.today(), period: st.period, cat: st.cat, q: st.q, open: st.open });
  const lines = () => S().txns.filter(H.filed);
  const count = () => lines().length;

  // ---------------- drawing ----------------
  const span = r => (r.first === r.last ? usDate(r.first) : usDate(r.first) + ' – ' + usDate(r.last));
  const hid = (act, label, name, extra) => `<button type="button" class="btn${extra || ''}" data-act="${act}" aria-label="${esc(name)}">${label}</button>`;
  const name = id => (acc(id) || {}).name || '';
  // the same list as everywhere else, without what these lines can never be
  function catList(row) {
    const t = row.line, income = S().accounts.find(a => a.type === 'income' && !a.archived);
    return L.catOptions(t.categoryId, t.accountId, L.isBankDeposit(t), !!income && !L.allowedCat(t, income.id));
  }
  // all the lines a change of this payee moves (bank wording with no name: only this row's)
  const payeeLines = row => { const key = options().key; return lines().filter(t => key(t) === row.key); };
  function changeBox(row) {
    const n = payeeLines(row).length;
    return `<div class="ah-change" role="group" aria-label="Change the category of ${esc(row.payee)}">
      <p class="small muted">This moves ${n === 1 ? 'the 1 line' : 'all ' + n.toLocaleString('en-US') + ' lines'} the AI filed for this payee.</p>
      <div class="ah-pick"><label class="field">Pick a category<select id="ahCat">${catList(row)}</select></label>${hid('ahApply', 'Change', 'Change ' + row.payee + ' to the picked category', ' primary')}</div>
      <div class="ah-pick"><label class="field">Or type it<input type="text" id="ahWords" maxlength="100" placeholder="For example: utilities" autocomplete="off"></label>${hid('ahType', 'Use it', 'Use the typed category for ' + row.payee)}</div>
      <p class="small ah-err" role="alert">${esc(st.err)}</p>
      <button type="button" class="link" data-act="ahCancel">Cancel</button></div>`;
  }
  function rowHtml(row, i, worth) {
    const why = H.reason(row.line, (S().payeeInfo || {})[C.normPayee(row.line.payee)]);
    const left = row.n - row.checked, cat = name(row.catId);
    const mark = !left ? '<span class="chip ah-ok">Checked by you</span>' : row.checked ? `<span class="chip">${row.checked} of ${row.n} checked</span>` : '';
    const buttons = canEdit() ? `<div class="ah-acts">${left ? hid('ahRight', 'Looks right', 'Looks right: ' + row.payee + ', ' + cat) : ''}${hid('ahChange', 'Change', 'Change the category of ' + row.payee + ', now ' + cat)}${hid('ahBack', 'Put back', 'Put back ' + row.payee + ', ' + cat)}</div>` : '';
    return `<li class="ah-row" data-row="${esc(row.id)}" data-i="${i}">
      <div class="ah-head"><h3>${esc(row.payee || '(no name)')}</h3>${worth ? `<span class="ah-cat">${esc(cat)}</span>` : ''}${mark}</div>
      <p class="small muted">${n_(row.n, 'transaction')} · <b>${money(row.sum)}</b> · ${span(row)}${row.filed ? ' · filed ' + usDate(H.dayOf(row.filed)) : ''}</p>
      ${worth ? `<ul class="ah-flags">${row.reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <p class="ah-why">${esc(why.text)}${why.url ? ` <a href="${esc(why.url)}" target="_blank" rel="noopener noreferrer">${esc(why.site)}</a>` : ''}</p>
      ${window.ledgerTxnList ? window.ledgerTxnList(row.lines, { key: 'ah:' + row.id, closed: true }) : ''}
      ${buttons}${st.change === row.id && canEdit() ? changeBox(row) : ''}</li>`;
  }
  // the rows in the order shown, so a button finds its row by number
  let rows = [], groups = [];
  function listHtml() {
    model = H.build(S(), options()); rows = []; groups = [];
    let room = st.limit, html = '';
    const put = (list, worth) => list.slice(0, Math.max(0, room)).map(r => { room--; rows.push(r); return rowHtml(r, rows.length - 1, worth); }).join('');
    const all = model.worth.length + model.cats.reduce((n, c) => n + c.rows.length, 0);
    if (model.worth.length) html += `<section class="panel ah-sec ah-worth" aria-labelledby="ahWorth"><h2 id="ahWorth">Worth a look</h2><ul class="ah-list">${put(model.worth, true)}</ul></section>`;
    model.cats.forEach((c, k) => {
      if (room <= 0) return;
      groups.push(c);
      const open = c.rows.reduce((n, r) => n + r.n - r.checked, 0);
      html += `<section class="panel ah-sec" aria-labelledby="ahC${k}"><div class="ah-sechead"><div><h2 id="ahC${k}">${esc(c.name)}</h2><p class="small muted">${n_(c.n, 'transaction')} · ${money(c.sum)}</p></div>
        ${canEdit() && open ? `<button type="button" class="btn" data-act="ahRightAll" data-g="${groups.length - 1}" aria-label="All of these look right: ${esc(c.name)}, ${n_(open, 'transaction')}">All of these look right</button>` : ''}</div>
        <ul class="ah-list">${put(c.rows, false)}</ul></section>`;
    });
    if (!all) html = `<div class="panel empty">${model.total.n ? 'Nothing the AI did matches these filters.' : 'The AI has not sorted anything by itself in this company. When it does, it shows up here.'}</div>`;
    const left = all - rows.length;
    const some = model.total.n && model.shown.n !== model.total.n ? `<p class="small muted" role="status">Showing ${model.shown.n.toLocaleString('en-US')} of ${model.total.n.toLocaleString('en-US')}.</p>` : '';
    return some + html + (left > 0 ? `<p class="ah-morewrap"><button type="button" class="btn" data-act="ahMore">Show more payees (${left.toLocaleString('en-US')} left)</button></p>` : '');
  }
  function topHtml() {
    const t = model.total;
    if (!t.n) return '';
    return `<p class="ah-sum">The AI sorted <b>${n_(t.n, 'transaction')}</b> by itself, <b>${money(t.sum)}</b>. ${t.worth ? `<b>${t.worth.toLocaleString('en-US')}</b> ${t.worth === 1 ? 'is' : 'are'} worth a look.` : 'Nothing stands out.'}</p>
      <p class="ah-count">${t.unchecked ? `<b>${t.unchecked.toLocaleString('en-US')}</b> not checked yet` : 'All checked by you'}</p>`;
  }
  views.aihistory = () => {
    const list = listHtml();   // counts first
    const used = new Set(lines().map(t => t.categoryId));
    const cats = L.sortAccs(S().accounts.filter(a => used.has(a.id)));
    if (st.cat && !used.has(st.cat)) st.cat = '';
    const period = (k, label) => `<button type="button" class="btn ah-period${st.period === k ? ' on' : ''}" aria-pressed="${st.period === k}" data-act="ahPeriod" data-p="${k}">${label}</button>`;
    return `<div class="ah"><div class="page-head"><div><h1 id="ahTitle" tabindex="-1">Done by the AI</h1><p class="sub">${esc(S().company)}${canEdit() ? '' : ' · view only'}</p></div>
        <div class="toolbar" style="margin:0"><button type="button" class="btn" data-act="ahLeave">Back</button></div></div>
      ${msg ? `<div class="notice ah-msg"><span id="ahMsg" role="status" tabindex="-1">${esc(msg)}</span>${undos.length && canEdit() ? '<button type="button" class="btn" data-act="ahUndo">Undo</button>' : ''}</div>` : ''}
      <div id="ahTop">${topHtml()}</div>
      ${count() ? `<div class="ah-filters"><div class="ah-periods" role="group" aria-label="When it was filed">${period('week', 'This week')}${period('month', 'This month')}${period('all', 'All')}</div>
        <select id="ahFCat" data-ah="cat" aria-label="Category"><option value="">All categories</option>${cats.map(a => `<option value="${esc(a.id)}"${a.id === st.cat ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
        <input type="search" id="ahQ" data-ah="q" value="${esc(st.q)}" placeholder="Search by name" aria-label="Search by name">
        <label class="ah-only"><input type="checkbox" class="check" id="ahOpenOnly" data-ah="open"${st.open ? ' checked' : ''}> Only not checked</label></div>` : ''}
      <div id="ahList">${list}</div></div>`;
  };
  // the small "Show the transactions" lines are shared with the question cards: here each says whose they are
  afterRender.aihistory = () => {
    document.querySelectorAll('#main .ah-row').forEach(li => {
      const s = li.querySelector('.tl summary'), r = rows[+li.dataset.i];
      if (s && r) s.setAttribute('aria-label', (r.n === 1 ? 'Show the transaction' : 'Show the transactions') + ' for ' + r.payee);
    });
    seen = sign();
  };

  // ---------------- redrawing ----------------
  const main = () => document.getElementById('main');
  function redraw(focus) {
    const top = main().scrollTop; L.render(); main().scrollTop = top;
    const el = focus && main().querySelector(focus); if (el) el.focus({ preventScroll: focus !== '#ahMsg' });
  }
  const relist = () => { st.change = ''; st.limit = PAGE; main().querySelector('#ahList').innerHTML = listHtml(); afterRender.aihistory(); };

  // ---------------- doing and undoing ----------------
  function act(said, fn) {
    if (!canEdit()) return;
    const before = copy();
    const more = fn();
    const change = R.diff(before, copy());
    st.change = ''; st.err = '';
    if (change) { const text = more ? said + ' Also ' + more.text.replace(/^and /, '') + '.' : said; undos.push({ change, book: SV.current().file, said: text }); msg = text; L.save(); L.updateBadge(); } else msg = 'Nothing to change.';
    redraw('#ahMsg');
  }
  function undo() {
    const u = undos.pop(); if (!u || !canEdit() || u.book !== SV.current().file) return;
    const kept = R.revert(S(), u.change).kept;
    L.save(); L.updateBadge();
    msg = kept ? 'Undone, except what was changed since.' : 'Undone.';
    st.change = ''; redraw('#ahMsg');
  }
  const check = list => { const at = Date.now(); list.forEach(t => { if (!t.auto.ok) t.auto.ok = at; }); };
  // a matched line filed somewhere else lets go of its other side first, or that money would be in neither place
  function unpair(t) {
    if (!t.transferWith) return;
    const other = S().txns.find(x => x.id === t.transferWith);
    if (other) { delete other.matchOf; other.ignored = false; }
    delete t.transferWith;
  }
  function change(row, catId) {
    const to = acc(catId); if (!to) return;
    const all = payeeLines(row).filter(t => t.categoryId !== catId), ok = all.filter(t => L.allowedCat(t, catId));
    if (!ok.length) { st.err = all.length ? to.name + ' can’t be used for these: money coming into a bank or card account isn’t income.' : 'They are under ' + to.name + ' already.'; return redraw('#ahCat'); }
    act(row.payee + ' → ' + to.name + ' (' + n_(ok.length, 'transaction') + '). I will remember that.' + (ok.length < all.length ? ' ' + n_(all.length - ok.length, 'line') + ' can’t go there and stayed.' : ''), () => {
      ok.forEach(t => { unpair(t); t.categoryId = catId; delete t.why; });
      const info = (S().payeeInfo || {})[C.normPayee(row.payee)]; if (info) info.catId = catId;
      return window.LedgerAutoBooks ? window.LedgerAutoBooks.learn(ok.map(t => t.id), { inStep: true }) : null;
    });
  }
  // back to a question, and never filed by the program again (as "Put back" on What was done does)
  function putBack(row) {
    act(row.payee + ' is put back (' + n_(row.n, 'transaction') + '). I will ask you about it.', () => {
      const ids = new Set(row.lines.map(t => t.id)), auto = S().auto || (S().auto = {}), last = auto.last;
      const mine = () => S().txns.filter(t => ids.has(t.id));
      mine().forEach(t => { delete t.auto.ok; unpair(t); });
      // lines of the last run go back to exactly how they were before it
      if (last) (last.changes || []).slice().reverse().forEach(c => { if (c.txns) R.revert(S(), { txns: Object.assign({}, c.txns, { items: c.txns.items.filter(x => ids.has(x.id)) }) }); });
      const no = auto.no || (auto.no = {}), seen_ = auto.seen || (auto.seen = {}), ask = auto.ask || (auto.ask = {});
      mine().forEach(t => {
        no[t.id] = 1; seen_[t.id] = 1; delete t.auto;
        if (!L.isUncat(t)) { t.categoryId = L.defaultCat(t); delete t.why; }
        ask[L.similarKey(t)] = 1;
      });
      if (last && last.filed) last.filed = last.filed.filter(id => !ids.has(id));
    });
  }

  // ---------------- the buttons ----------------
  const rowOf = b => rows[+b.closest('.ah-row').dataset.i];
  acts.ahOpen = () => open();
  function open() {
    if (L.view !== 'aihistory') { from = L.view; msg = ''; st = blank(); }
    L.go('aihistory');
    const h = main().querySelector('#ahTitle'); if (h) h.focus({ preventScroll: true });
  }
  acts.ahLeave = () => L.go(from);
  acts.ahPeriod = b => { st.period = b.dataset.p; st.limit = PAGE; st.change = ''; redraw(`[data-p="${st.period}"]`); };
  acts.ahMore = () => { const n = rows.length; st.limit += MORE; redraw(); const el = main().querySelector(`.ah-row[data-i="${n}"] button, .ah-row[data-i="${n}"] summary`); if (el) el.focus({ preventScroll: true }); };
  acts.ahRight = b => { const r = rowOf(b); act(r.payee + ' is marked checked.', () => check(r.lines)); };
  acts.ahRightAll = b => {
    const c = groups[+b.dataset.g], list = c.rows.flatMap(r => r.lines).filter(t => !t.auto.ok);
    act(n_(list.length, 'transaction') + ' under ' + c.name + ' marked checked.', () => check(list));
  };
  acts.ahChange = b => { const r = rowOf(b); st.change = st.change === r.id ? '' : r.id; st.err = ''; redraw(st.change ? '#ahCat' : ''); };
  acts.ahCancel = b => { const i = b.closest('.ah-row').dataset.i; st.change = ''; st.err = ''; redraw(`.ah-row[data-i="${i}"] [data-act="ahChange"]`); };
  acts.ahApply = b => {
    const r = rowOf(b), id = b.closest('.ah-change').querySelector('#ahCat').value;
    if (!acc(id)) { st.err = 'Pick a category first.'; return redraw('#ahCat'); }
    change(r, id);
  };
  function typed(b) {
    const r = rowOf(b), box = b.closest('.ah-change').querySelector('#ahWords'), text = box.value.trim(), W = window.LedgerCheckWords;
    const all = S().accounts.filter(a => !a.archived && !a.sys && L.allowedCat(r.line, a.id));
    const cats = W ? W.allowed(text, all) : all;
    const c = text && (R.sameName(cats, text) || (W && W.named(text, cats)));
    if (c) return change(r, c.id);
    st.err = text ? 'I don’t have a category called that for these lines. Type its name, or pick it from the list above (“+ New category…” makes one).' : 'Type the name of a category first.';
    b.closest('.ah-change').querySelector('.ah-err').textContent = st.err; box.focus();
  }
  acts.ahType = typed;
  acts.ahBack = b => putBack(rowOf(b));
  acts.ahUndo = undo;
  const root = document.getElementById('main');
  root.addEventListener('input', e => { if (e.target.dataset.ah === 'q') { st.q = e.target.value; relist(); } });
  root.addEventListener('change', e => {
    const k = e.target.dataset.ah;
    if (k === 'cat') { st.cat = e.target.value; relist(); } else if (k === 'open') { st.open = e.target.checked; relist(); }
  });
  root.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.target.id !== 'ahWords' || e.isComposing) return;
    e.preventDefault(); typed(e.target.closest('.ah-change').querySelector('[data-act="ahType"]'));
  });
  // the run that files by itself, or another device, changed the books while the page is open
  const sign = () => { let n = 0, ok = 0; S().txns.forEach(t => { if (H.filed(t)) { n++; if (t.auto.ok) ok++; } }); return n + '|' + ok; };
  let seen = '';
  setInterval(() => {
    if (L.view !== 'aihistory' || st.change || /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName)) return;
    if (sign() !== seen) redraw();
  }, 2000);

  // ---------------- ways in: the chat's More tools, and typed words ----------------
  const button = cls => (count() ? `<button type="button" class="${cls || 'btn'}" data-act="ahOpen">Done by the AI</button>` : '');
  if (ST) {
    ST.aiHistoryButton = button;
    const baseTools = ST.toolButtons;
    if (baseTools) ST.toolButtons = () => baseTools() + button();
  }
  // -> true when the words are answered here
  function handle(q) {
    const CL = ST && ST.cl; if (!CL || !H.asks(q)) return false;
    CL.pushUser(q);
    const n = count();
    if (!n) { CL.reply('<p>I haven’t sorted anything by myself in this company.</p>'); CL.redraw(); return true; }
    CL.reply(`<p>I sorted ${n_(n, 'transaction')} by myself. The list is on “Done by the AI”.</p><div class="bk-btns"><button type="button" class="btn sm" data-act="ahOpen">Done by the AI</button></div>`, 'I opened “Done by the AI”.');
    open();
    return true;
  }
  const baseAsk = acts.aiAsk, baseEx = acts.aiEx;
  if (baseAsk) acts.aiAsk = (...args) => { const el = document.querySelector('#askQ'), q = el ? el.value.trim() : ''; if (q && !ST.asking && handle(q)) return; return baseAsk(...args); };
  if (baseEx) acts.aiEx = b => { if (!handle(b.textContent.trim())) return baseEx(b); };

  const css = document.createElement('style');
  css.textContent = `
  .ah{max-width:920px;overflow-wrap:anywhere}
  .ah-sum{font-size:18px;margin:0 0 4px;line-height:1.45}
  .ah-count{margin:0 0 14px;color:var(--muted)}.ah-count b{color:var(--ink)}
  .ah-msg{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}
  .ah-msg span{flex:1 1 220px}
  .ah .btn{min-height:40px}
  .ah-filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 14px}
  .ah-periods{display:flex;gap:6px;flex-wrap:wrap}
  .ah-period.on{border-color:var(--accent);background:var(--accent-soft);font-weight:600}
  .ah-filters select,.ah-filters input[type=search]{min-height:40px;max-width:100%}
  .ah-filters input[type=search]{flex:1 1 180px;min-width:0}
  .ah-only{display:flex;gap:6px;align-items:center;min-height:40px}
  .ah-sec{margin:0 0 14px;padding:14px 16px}
  .ah-worth{border-color:var(--warn)}
  .ah-sec h2{margin:0}
  .ah-sechead{display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap}
  .ah-sechead p{margin:2px 0 0}
  .ah-list{list-style:none;margin:8px 0 0;padding:0}
  .ah-row{border-top:1px solid var(--line);padding:12px 0 8px}
  .ah-row p{margin:0 0 6px}
  .ah-head{display:flex;gap:4px 10px;align-items:center;flex-wrap:wrap}
  .ah-head h3{margin:0;font-size:15px;min-width:0}
  .ah-cat{color:var(--accent);font-weight:600}
  .ah-ok{background:var(--accent-soft)}
  .ah-flags{margin:0 0 8px;padding:8px 12px 8px 28px;background:var(--warn-soft);border-radius:8px}
  .ah-why a{color:var(--accent)}
  .ah-acts{display:flex;gap:8px;flex-wrap:wrap}
  .ah-change{margin:10px 0 4px;padding:12px;border:1px solid var(--accent);border-radius:10px}
  .ah-pick{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin:0 0 8px}
  .ah-pick .field{flex:1 1 200px;min-width:0;margin:0}
  .ah-pick select,.ah-pick input{width:100%;min-height:40px}
  .ah-err{color:var(--neg);margin:0!important}
  .ah-err:empty{display:none}
  .ah-morewrap{text-align:center}
  @media (max-width:760px){
    .ah .btn,.ah .link,.ah-filters select,.ah-filters input[type=search],.ah-only,.ah-pick select,.ah-pick input{min-height:44px}
    .ah-pick input,.ah-pick select,.ah-filters input,.ah-filters select{font-size:16px}
    .ah-acts .btn{flex:1 1 90px}
    .ah-filters select{flex:1 1 100%}
    .ah-sec{padding:12px}
  }`;
  document.head.appendChild(css);
})();
