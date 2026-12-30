/* Ledger Desk on a phone (600px and narrower): a home screen of cards, transactions as a list with a quick category picker,
   a "+" button for adding and scanning, and More as a full screen. The books logic is all app.js; this only shows it differently.
   A wider screen gets the usual pages. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer;
  if (!L) return;
  const { C, views, acts, viewState, render, save, toast, modal, closeModal, esc, money, usDate, today, uid, acc } = L;
  const small = matchMedia('(max-width: 600px)');
  const canEdit = () => !SV || SV.current().role !== 'view';
  const wide = { dashboard: views.dashboard, register: views.register };
  const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
  const ICONS = {
    scan: icon('<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10"/>'),
    expense: icon('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>'),
    invoice: icon('<path d="M6 3h8l4 4v14H6zM14 3v4h4M12 11v6M9 14h6"/>'),
    import: icon('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
    income: icon('<path d="M12 3v18M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H7"/>')
  };
  const uncategorized = () => L.live().filter(L.isUncat).length;

  // ---------------- home ----------------
  const quick = (act, label, ic, extra) => `<button type="button" class="ph-quick" data-act="${act}"${extra || ''}><span>${ICONS[ic]}</span>${label}</button>`;
  function home() {
    const d = L.dashboardData();
    const banks = L.sortAccs(L.S.accounts.filter(a => a.type === 'asset' && !a.archived))
      .map(a => ({ a, v: C.natural(a, d.all[a.id]) })).filter(x => x.a.detail === 'bank' || x.v).sort((x, y) => y.v - x.v);
    const open = L.openDocuments ? L.openDocuments() : null;
    const top = Math.max(1, d.inc, d.exp);
    const bar = (label, v, cls) => `<div class="ph-bar"><span>${label}</span><b class="num ${cls}">${money(v)}</b><i><u class="${cls}" style="width:${(Math.max(0, v) / top * 100).toFixed(1)}%"></u></i></div>`;
    const due = (kind, title, view) => {
      const o = open[kind];
      return `<button type="button" class="ph-line" data-act="goto" data-v="${view}"><span><b>${title}</b><small>${o.count ? o.count + ' open' + (o.overdue ? ' · <em>' + o.overdue + ' overdue</em>' : '') : 'Nothing open'}</small></span><strong class="num">${money(o.cents / 100)}</strong></button>`;
    };
    return (viewState.ai && viewState.ai.card ? viewState.ai.card() : '') + L.sampleBanner() + `<div class="ph-home">
      <h1 class="ph-sr">Dashboard</h1>
      ${canEdit() ? `<div class="ph-quicks" role="group" aria-label="Quick actions">
        ${quick('goto', 'Scan receipt', 'scan', ' data-v="scan"')}${quick('newTxn', 'Add expense', 'expense')}${quick('phInvoice', 'New invoice', 'invoice')}${quick('goto', 'Import statement', 'import', ' data-v="import"')}</div>` : ''}
      ${d.uncat ? `<button type="button" class="ph-card ph-review" data-act="phReview"><span><b>To review</b><small>${d.uncat} transaction${d.uncat === 1 ? ' needs' : 's need'} a category</small></span><strong>${d.uncat}</strong></button>` : ''}
      <section class="ph-card" aria-label="Cash and bank"><h2>Cash and bank</h2>
        <p class="ph-big num">${money(d.bank)}</p>
        ${banks.slice(0, 3).map(x => `<div class="ph-row"><span>${esc(x.a.name)}</span><span class="num">${money(x.v)}</span></div>`).join('')}
        <div class="ph-row ph-muted"><span>Owed on cards and loans</span><span class="num">${money(d.cards)}</span></div></section>
      <section class="ph-card" aria-label="Profit and loss"><div class="ph-card-head"><h2>Profit and loss</h2>
        <select data-change="dashRange" aria-label="Dashboard period">${d.periods.map(k => `<option value="${k}"${k === d.range ? ' selected' : ''}>${d.R[k][0]}</option>`).join('')}</select></div>
        <p class="ph-big num ${d.net < 0 ? 'neg' : 'pos'}">${money(d.net)}</p><p class="ph-muted ph-tight">Net income</p>
        ${bar('Income', d.inc, 'pos')}${bar('Expenses', d.exp, 'neg')}</section>
      ${open ? `<section class="ph-card ph-lines" aria-label="Bills and invoices">${due('bill', 'Bills to pay', 'purchaseBills')}${due('invoice', 'Invoices unpaid', 'salesInvoices')}</section>` : ''}
      ${d.spend.length ? `<section class="ph-card"><h2>Top spending</h2>${d.spend.slice(0, 4).map(x => `<div class="ph-row"><span>${esc(x.a.name)}</span><span class="num">${money(x.v)}</span></div>`).join('')}</section>` : ''}
      ${d.recent.length ? `<section class="ph-card ph-lines"><div class="ph-card-head"><h2>Recent</h2><button type="button" class="link" data-act="goto" data-v="register">View all</button></div>${d.recent.slice(0, 5).map(t => row(t, t.amount)).join('')}</section>` : ''}
    </div>`;
  }

  // ---------------- transactions ----------------
  function row(t, amount) {
    const category = t.matchOf ? 'Matched transfer' : t.ignored ? 'Ignored' : L.isUncat(t) ? '' : (acc(t.categoryId) || {}).name || '';
    return `<button type="button" class="ph-txn${t.ignored ? ' off' : ''}" data-act="phRow" data-id="${t.id}">
      <span class="ph-payee">${esc(t.payee)}</span><span class="ph-amt num${amount > 0 ? ' pos' : ''}">${amount > 0 ? '+' : ''}${money(amount)}</span>
      <span class="ph-meta">${category ? `<span class="ph-chip">${esc(category)}</span>` : '<span class="ph-chip review">Needs review</span>'}<small>${esc((acc(t.accountId) || {}).name || '')}</small></span>
      ${t.att && t.att.length ? (window.LedgerReceipts ? window.LedgerReceipts.mark(t, viewState.register.q, true) : '<span class="ph-clip">Photo</span>') : ''}</button>`;
  }
  const dayName = d => {
    const gap = Math.round((new Date(today()) - new Date(d)) / 864e5);
    return gap === 0 ? 'Today' : gap === 1 ? 'Yesterday' : new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' });
  };
  function list() {
    const st = viewState.register, R = L.ranges();
    const single = st.acct !== 'all' ? acc(st.acct) : null;
    const isCat = !!single && single.type !== 'asset' && single.type !== 'liability';
    const amountOf = t => single && !isCat && t.categoryId === single.id ? -t.amount : t.amount;
    const rows = L.registerRows().reverse().filter(t => st.dir === 'in' ? amountOf(t) > 0 : st.dir === 'out' ? amountOf(t) < 0 : true);
    const shown = rows.slice(0, st.limit), waiting = uncategorized();
    const chip = (key, label, on) => `<button type="button" class="ph-filter${on ? ' on' : ''}" aria-pressed="${on}" data-act="phFilter" data-f="${key}">${label}</button>`;
    let day = '';
    return L.sampleBanner() + `<div class="ph-list">
      <div class="ph-title"><h1>${single ? esc(single.name) : 'Transactions'}</h1><span class="ph-muted">${rows.length}</span></div>
      <input type="search" id="fQ" data-input="fQ" placeholder="Search payee, amount or receipt" aria-label="Search transactions" value="${esc(st.q)}">
      <div class="ph-filters" role="group" aria-label="Filters">
        ${chip('all', 'All', !st.uncat && !st.dir && !st.ai && !st.photo)}${chip('review', 'To review' + (waiting ? ' · ' + waiting : ''), !!st.uncat)}${chip('out', 'Money out', st.dir === 'out')}${chip('in', 'Money in', st.dir === 'in')}${chip('with', 'With receipt', st.photo === 'with')}${chip('without', 'No receipt', st.photo === 'without')}${st.ai || L.S.txns.some(t => t.auto && !t.ignored && !t.matchOf && t.auto.cat === t.categoryId) ? chip('ai', 'Done by the AI', !!st.ai) : ''}
        <select data-change="fAcct" aria-label="Account" class="ph-filter${single ? ' on' : ''}">${isCat ? `<option value="${single.id}" selected>${esc(single.name)}</option>` : ''}<option value="all">All accounts</option>${L.sortAccs(L.registers(true)).map(a => `<option value="${a.id}"${a.id === st.acct ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
        <select data-change="fRange" aria-label="Date range" class="ph-filter${st.range !== 'all' ? ' on' : ''}">${Object.entries(R).map(([k, v]) => `<option value="${k}"${st.range === k ? ' selected' : ''}>${v[0]}</option>`).join('')}<option value="custom"${st.range === 'custom' ? ' selected' : ''}>Custom dates</option></select>
      </div>
      ${st.range === 'custom' ? `<div class="ph-dates"><input type="date" data-change="fFrom" value="${st.from}" aria-label="From"><input type="date" data-change="fTo" value="${st.to}" aria-label="To"></div>` : ''}
      <div class="ph-card ph-lines ph-rows">${shown.map(t => { const head = t.date !== day ? `<h3>${dayName(t.date)}</h3>` : ''; day = t.date; return head + (swipable(t) ? `<div class="ph-swipe"><span class="ph-behind" aria-hidden="true">Category</span>${row(t, amountOf(t))}</div>` : row(t, amountOf(t))); }).join('') ||
        `<p class="ph-empty">${st.uncat ? 'Nothing left to review.' : L.S.txns.length ? 'No transactions match.' : 'No transactions yet. Scan a receipt or import a statement with the + button.'}</p>`}</div>
      ${rows.length > shown.length ? `<button type="button" class="btn ph-wide" data-act="more">Show more (${rows.length - shown.length} left)</button>` : ''}
      ${st.ai && window.LedgerAIHistoryRules ? '<button type="button" class="btn ph-wide" data-act="ahOpen">See them by payee</button>' : ''}
      <div class="ph-more">${waiting && canEdit() ? '<button type="button" class="btn" data-act="autoAll">Auto-categorize</button>' : ''}<button type="button" class="btn" data-act="phFull">Full table and bulk tools</button></div>
    </div>`;
  }

  // ---------------- quick category picker ----------------
  const sheet = document.createElement('dialog');
  sheet.id = 'phSheet'; sheet.className = 'ph-sheet'; sheet.setAttribute('aria-labelledby', 'phSheetTitle');
  document.body.appendChild(sheet);
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
  const sheetHead = (title, detail) => `<div class="ph-sheet-head"><div><h2 id="phSheetTitle">${title}</h2>${detail ? `<p>${detail}</p>` : ''}</div><button type="button" class="btn" data-close>Close</button></div>`;
  const openSheet = html => { sheet.innerHTML = html; sheet.querySelector('[data-close]').onclick = () => sheet.close(); if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; };

  const similarTo = (t, id) => L.live().filter(x => x !== t && L.isUncat(x) && L.similarKey(x) === L.similarKey(t) && L.allowedCat(x, id));
  function categorize(t, id, also, rule) {
    if (t.transferWith && id !== t.categoryId) { const other = L.S.txns.find(x => x.id === t.transferWith); if (other) { delete other.matchOf; other.ignored = false; } delete t.transferWith; }
    const more = also ? similarTo(t, id) : [];
    delete t.why; t.categoryId = id;
    more.forEach(x => { x.categoryId = id; delete x.why; });
    if (rule) {
      const match = L.suggestMatch(t.payee), sign = t.amount < 0 ? 'out' : 'in';
      const old = L.S.rules.find(r => r.match.toLowerCase() === match.toLowerCase() && r.sign === sign);
      if (old) old.categoryId = id; else L.S.rules.push({ id: uid(), match, sign, categoryId: id, rename: '' });
    }
    save(); render();
    toast(acc(id).name + (more.length ? ' · ' + more.length + ' similar too' : '') + (rule ? ' · rule saved' : ''));
    if (window.LedgerAutoBooks && window.LedgerAutoBooks.learn([t.id].concat(more.map(x => x.id)))) render();
  }
  function picker(t) {
    const photo = t.att && t.att.length && window.ledgerPhotos;
    // money coming into a bank or card account is never income here
    const allowed = L.sortAccs(L.S.accounts.filter(a => !a.archived && !a.sys && L.allowedCat(t, a.id)));
    const order = t.amount < 0 ? ['expense', 'liability', 'asset', 'equity', 'income'] : ['income', 'expense', 'liability', 'asset', 'equity'];
    const rule = C.matchRule(L.S.rules, t), before = L.memorized()[C.normPayee(t.payee)];
    const likely = [rule && rule.categoryId, before, t.categoryId].filter((id, i, all) => id && all.indexOf(id) === i && allowed.some(a => a.id === id));
    const generic = C.isBankWording(t.payee);
    const count = generic ? 0 : L.live().filter(x => x !== t && L.isUncat(x) && L.similarKey(x) === L.similarKey(t)).length;
    const option = a => `<button type="button" class="ph-option${a.id === t.categoryId ? ' on' : ''}" data-cat="${a.id}"><span>${esc(a.name)}</span><i aria-hidden="true">${a.id === t.categoryId ? '✓' : ''}</i></button>`;
    const groups = query => {
      const q = query.trim().toLowerCase(), match = a => !q || a.name.toLowerCase().includes(q);
      const top = !q && likely.length ? `<h3>Suggested</h3>${likely.map(id => option(acc(id))).join('')}` : '';
      return top + (order.map(type => { const found = allowed.filter(a => a.type === type && match(a)); return found.length ? `<h3>${L.TYPE_LABEL[type]}</h3>${found.map(option).join('')}` : ''; }).join('') || '<p class="ph-empty">No category matches.</p>');
    };
    openSheet(sheetHead(esc(t.payee), `${money(t.amount)} · ${usDate(t.date)} · ${esc((acc(t.accountId) || {}).name || '')}`) +
      `<input type="search" id="phFind" placeholder="Search categories" aria-label="Search categories" autocomplete="off">
      ${count ? `<label class="ph-switch"><input type="checkbox" id="phAlso"><span>Also the ${count} similar one${count === 1 ? '' : 's'}</span></label>` : ''}
      ${generic ? '' : `<label class="ph-switch"><input type="checkbox" id="phRule"><span>Always do this for “${esc(L.suggestMatch(t.payee))}” (Bank Rule)</span></label>`}
      <div id="phOptions">${groups('')}</div>
      ${photo ? '<button type="button" class="btn ph-wide" id="phPhoto">📎 See the receipt</button>' : ''}<button type="button" class="btn ph-wide" id="phEdit">Edit all details${photo ? '' : t.amount < 0 ? ' or add a receipt' : ''}</button>`);
    if (photo) sheet.querySelector('#phPhoto').onclick = () => { sheet.close(); window.ledgerPhotos.view(t.att); };
    sheet.querySelector('#phFind').oninput = e => { sheet.querySelector('#phOptions').innerHTML = groups(e.target.value); };
    sheet.querySelector('#phEdit').onclick = () => { sheet.close(); L.txnModal(t); };
    sheet.querySelector('#phOptions').onclick = e => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      const also = sheet.querySelector('#phAlso'), always = sheet.querySelector('#phRule');
      const wantAlso = !!also && also.checked, wantRule = !!always && always.checked;
      sheet.close();
      categorize(t, b.dataset.cat, wantAlso, wantRule);
    };
  }

  // ---------------- swipe a row left: a few likely categories right under it ----------------
  const swipable = t => canEdit() && !t.matchOf && !t.ignored && t.source !== 'income' && t.source !== 'opening';
  const stillness = matchMedia('(prefers-reduced-motion: reduce)');
  function likelyFor(t) {
    const rule = C.matchRule(L.S.rules, t), before = L.memorized()[C.normPayee(t.payee)];
    const used = new Map();
    L.live().forEach(x => { if ((x.amount < 0) === (t.amount < 0) && !L.isUncat(x)) used.set(x.categoryId, (used.get(x.categoryId) || 0) + 1); });
    const often = [...used].sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const spare = L.sortAccs(L.S.accounts.filter(a => a.type === (t.amount < 0 ? 'expense' : 'income') && !a.sys)).map(a => a.id);
    return [rule && rule.categoryId, before].concat(often, spare)
      .filter((id, i, all) => { const a = id && acc(id); return a && !a.archived && !a.sys && id !== t.categoryId && all.indexOf(id) === i && L.allowedCat(t, id); }).slice(0, 3);
  }
  const closeStrip = () => document.querySelector('.ph-strip')?.remove();
  function openStrip(wrap) {
    const t = L.S.txns.find(x => x.id === wrap.querySelector('.ph-txn').dataset.id);
    if (!t) return;
    closeStrip();
    const strip = document.createElement('div');
    strip.className = 'ph-strip';
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', 'Quick category for ' + t.payee);
    strip.innerHTML = likelyFor(t).map(id => `<button type="button" data-quick="${id}">${esc(acc(id).name)}</button>`).join('') +
      '<button type="button" data-quick="all">All categories…</button><button type="button" data-quick="" aria-label="Close quick categories">✕</button>';
    strip.onclick = e => {
      const b = e.target.closest('[data-quick]');
      if (!b) return;
      const id = b.dataset.quick;
      strip.remove();
      if (id === 'all') { picker(t); return; }
      if (!id) return;
      // a matched transfer keeps its other half: the full picker takes care of that
      if (t.transferWith) { picker(t); return; }
      const was = t.categoryId, why = t.why;
      delete t.why; t.categoryId = id; save(); render();
      toast(acc(id).name, 'Undo', () => { const now = L.S.txns.find(x => x.id === t.id); if (!now) return; now.categoryId = was; if (why) now.why = why; save(); render(); });
      if (window.LedgerAutoBooks && window.LedgerAutoBooks.learn([t.id])) render();   // the message is then the followers', with their Undo
    };
    wrap.after(strip);
    strip.querySelector('button').focus({ preventScroll: true });
    strip.scrollIntoView({ block: 'nearest' });
  }
  const page = document.getElementById('main');
  let drag = null, swallow = 0;
  const settle = () => { if (!drag) return; drag.row.style.transform = ''; drag.wrap.classList.remove('dragging'); drag = null; };
  page.addEventListener('pointerdown', e => {
    settle();
    const wrap = e.target.closest('.ph-swipe');
    if (!wrap || e.pointerType === 'mouse' || !e.isPrimary) return;
    drag = { wrap, row: wrap.querySelector('.ph-txn'), x: e.clientX, y: e.clientY, id: e.pointerId, dx: 0, on: false };
  });
  page.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { drag = null; return; }   // it is a scroll: leave it alone
      if (dx > -14 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      drag.on = true;
      try { drag.row.setPointerCapture(e.pointerId); } catch (x) { /* the finger is followed anyway */ }
      if (!stillness.matches) drag.wrap.classList.add('dragging');
    }
    drag.dx = dx;
    if (!stillness.matches) drag.row.style.transform = 'translateX(' + Math.max(-110, Math.min(0, dx)) + 'px)';
  });
  page.addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const { wrap, on, dx } = drag;
    settle();
    if (!on) return;
    swallow = Date.now() + 400;   // the tap that a browser may add after a swipe
    if (dx <= -60) openStrip(wrap);
  });
  page.addEventListener('pointercancel', settle);
  page.addEventListener('click', e => { if (Date.now() < swallow && e.target.closest('.ph-swipe')) { e.stopPropagation(); e.preventDefault(); } swallow = 0; }, true);

  // ---------------- the + button ----------------
  const addButton = document.getElementById('navAdd');
  function addSheet() {
    if (!canEdit()) { toast('This company was shared with you to look at only.'); return; }
    const item = (key, ic, title, note) => `<button type="button" class="ph-option ph-action" data-add="${key}"><em>${ICONS[ic]}</em><span><b>${title}</b><small>${note}</small></span></button>`;
    openSheet(sheetHead('Add', esc(L.S.company)) +
      item('scan', 'scan', 'Scan a bill or receipt', 'Take a photo, the AI computer reads it') +
      item('expense', 'expense', 'Add expense', 'Type a transaction') +
      item('income', 'income', 'Record income', 'Money you earned') +
      item('invoice', 'invoice', 'New invoice', 'For a customer') +
      item('bill', 'expense', 'New bill', 'To pay a supplier later') +
      item('import', 'import', 'Import statement', 'Bank or card file'));
    sheet.querySelectorAll('[data-add]').forEach(b => {
      b.onclick = () => {
        sheet.close();
        const k = b.dataset.add;
        if (k === 'scan') L.go('scan');
        else if (k === 'expense') L.txnModal(null);
        else if (k === 'income') L.incomeModal(null);
        else if (k === 'import') L.go('import');
        else if (acts.businessNewDoc) acts.businessNewDoc({ dataset: { record: k } });
      };
    });
  }
  if (addButton) addButton.onclick = addSheet;

  // ---------------- More, as a whole screen ----------------
  const side = document.getElementById('ledgerSidebar');
  const moreHead = document.createElement('div');
  moreHead.className = 'ph-more-head';
  moreHead.innerHTML = '<h2>More</h2><button type="button" class="btn" id="phMoreClose">Close</button>';
  side.insertBefore(moreHead, side.firstChild);
  moreHead.querySelector('button').onclick = () => document.getElementById('navBackdrop').click();

  Object.assign(acts, {
    phReview: () => { Object.assign(viewState.register, { uncat: true, dir: '', full: false, acct: 'all', q: '', range: 'all', from: '', to: '' }); L.go('register'); },
    phInvoice: () => { if (acts.businessNewDoc) acts.businessNewDoc({ dataset: { record: 'invoice' } }); },
    phFilter: b => {
      const st = viewState.register, f = b.dataset.f;
      if (f === 'all') { st.uncat = false; st.dir = ''; st.ai = false; st.photo = ''; }
      else if (f === 'with' || f === 'without') st.photo = st.photo === f ? '' : f;
      else if (f === 'ai') st.ai = !st.ai;
      else if (f === 'review') st.uncat = !st.uncat;
      else st.dir = st.dir === f ? '' : f;
      render();
    },
    phRow: b => {
      const t = L.S.txns.find(x => x.id === b.dataset.id);
      if (!t) return;
      if (!canEdit()) { toast(t.payee + ' · ' + money(t.amount) + ' (view only)'); return; }
      if (t.matchOf || t.ignored || t.source === 'income' || t.source === 'opening') L.txnModal(t); else picker(t);
    },
    phFull: () => { viewState.register.full = true; viewState.register.dir = ''; render(); },
    phShort: () => { viewState.register.full = false; render(); }
  });

  // A figure wider than the space it has (very large text, very large amount) is made smaller, never wrapped
  const FIGURES = '.ph-big, .ph-bar b, .ph-line strong, .ph-amt, .ph-row .num, .kpi .val';
  function fit() {
    if (!small.matches) return;
    for (const el of document.querySelectorAll('#main :is(' + FIGURES + ')')) {
      if (el.dataset.fit !== undefined) { el.style.fontSize = el.dataset.fit; delete el.dataset.fit; }
      const box = el.parentElement, css = getComputedStyle(box);
      const room = box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      for (let i = 0; i < 10 && room > 0 && el.scrollWidth > Math.ceil(room); i++) {
        const size = parseFloat(getComputedStyle(el).fontSize);
        if (size <= 10) break;
        if (el.dataset.fit === undefined) el.dataset.fit = el.style.fontSize;
        el.style.setProperty('font-size', size * .92 + 'px', 'important');
      }
    }
  }
  let fitting = 0;
  const refit = () => { cancelAnimationFrame(fitting); fitting = requestAnimationFrame(fit); };
  new MutationObserver(refit).observe(document.getElementById('main'), { childList: true, subtree: true });
  addEventListener('resize', refit);

  views.dashboard = () => small.matches && (L.S.txns.length || L.journals().length) ? home() : wide.dashboard();
  views.register = () => {
    if (!small.matches) return wide.register();
    return viewState.register.full ? '<button type="button" class="btn ph-wide" data-act="phShort">← Back to the simple list</button>' + wide.register() : list();
  };
  small.addEventListener('change', () => { if (sheet.open) sheet.close(); render(); });
  if (L.view === 'dashboard' || L.view === 'register') render();
})();

/* The phone's Back button (QA S18). Without this, Back left Ledger Desk even with a window or sheet open.
   One browser history step is kept for each open window, sheet or menu, and for each screen you moved through:
   Back closes the top one, then goes to the screen before; only after that does it leave Ledger Desk.
   Touch screens and narrow windows only.
   If window.ledgerDesk.back() is there (the all-in-one app's hooks) it does the closing, so there is one set of rules. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp;
  if (!L) return;
  const touch = matchMedia('(max-width: 600px), (pointer: coarse)');
  const $ = id => document.getElementById(id);
  let trail = [], here = L.view, used = false, steps = 0, moving = false;

  const layers = () => document.querySelectorAll('dialog[open]').length + ($('modal').hidden ? 0 : 1) + ($('navBackdrop').hidden ? 0 : 1);
  function closeTop() {
    if (window.ledgerDesk && window.ledgerDesk.back) return window.ledgerDesk.back();
    const dialogs = document.querySelectorAll('dialog[open]');
    if (dialogs.length) { dialogs[dialogs.length - 1].close(); return true; }
    if (!$('modal').hidden) {
      // its own Cancel / Close button first, so a waiting question gets its "no"
      const no = [...$('modalCard').querySelectorAll('button')].find(b => /^(cancel|close)$/i.test(b.textContent.trim()));
      if (no) no.click();
      if (!$('modal').hidden) L.closeModal();
      return true;
    }
    if (!$('navBackdrop').hidden) { $('navBackdrop').click(); return true; }
    return false;
  }
  function sync() {
    if (L.view !== here) {
      const at = trail.indexOf(L.view);
      if (at >= 0) trail.length = at;            // went back to an earlier screen by tapping: forget what came after
      else if (used) trail.push(here);
      here = L.view;
    }
    if (moving) return;
    const need = touch.matches ? trail.length + layers() : 0;
    while (steps < need) history.pushState({ ldBack: ++steps }, '');
    if (need < steps) { moving = true; history.go(need - steps); steps = need; }   // closed with its own button: drop the spare steps
  }
  addEventListener('popstate', () => {
    if (moving) { moving = false; sync(); return; }
    if (!steps) return;
    steps--;
    if (!closeTop() && trail.length) { here = trail.pop(); L.go(here); }
    setTimeout(sync, 0);
  });
  const mark = () => { used = true; };
  addEventListener('pointerdown', mark, true);
  addEventListener('keydown', mark, true);
  new MutationObserver(sync).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'hidden'] });
  // steps left over from before a reload go away
  if (history.state && history.state.ldBack) { moving = true; history.go(-history.state.ldBack); }
})();
