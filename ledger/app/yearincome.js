/* Ledger Desk AI chat: "record the income for the whole year". A table of the bank deposits, made by code (no AI, works with it off);
   nothing changes before the button. The rules are in yearincome-rules.js. Loaded by bridge.js after the other chat files, so it sees
   typed words first, also while a question is open (the question stays open). Uses the chat of chatlist.js (ST.cl). */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, Y = window.LedgerYearIncome;
  if (!L || !SV || !Y || !L.viewState.ai || !L.viewState.ai.cl) return;
  const { C, acts, views, esc, usDate, acc } = L;
  const ST = L.viewState.ai, BK = ST.bk, CL = ST.cl, S = () => L.S;
  const canEdit = () => SV.current().role !== 'view';
  const books = () => ({ accounts: S().accounts, txns: S().txns, journals: L.journals(), storeOf: L.storeOf });
  const dep = () => L.sysAcc('deposits');
  const money = c => L.money(c / 100);
  const plural = (n, w) => n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
  const incomes = () => L.sortAccs(S().accounts.filter(a => a.type === 'income' && !a.archived && !a.sys));
  const CARDS = {};
  let serial = 0, newestCard = '';

  // the Profit & Loss figure for the year, counted as the report counts it
  function yearRange(year) { const today = L.today(); return [year + '-01-01', year === today.slice(0, 4) ? today : year + '-12-31']; }
  function profit(year) {
    const [from, to] = yearRange(year), d = C.debits(L.live().concat(L.journals()), { from, to });
    let v = 0; S().accounts.forEach(a => { if (a.type === 'income') v += C.natural(a, d[a.id]); if (a.type === 'expense') v -= C.natural(a, d[a.id]); });
    return Math.round(v * 100);
  }
  const profitSays = year => { const v = profit(year); return 'Your profit for ' + year + ' is now ' + money(v) + '.'; };
  const mine = () => S().txns.filter(t => t.yearInc && !t.ignored);

  // ---------------- the card ----------------
  const catSelect = (value, attr, label) => `<select ${attr} aria-label="${esc(label)}">${incomes().map(a => `<option value="${esc(a.id)}"${a.id === value ? ' selected' : ''}>${esc(a.name)}</option>`).join('') || '<option value="">Sales (new)</option>'}</select>`;
  const lineList = (card, r) => (window.ledgerTxnList ? window.ledgerTxnList(r.lines, { key: 'yi:' + card.key + ':' + r.key, closed: true }) : '');
  function rowHtml(card, a, r) {
    const on = r.key in card.pick.on ? card.pick.on[r.key] : r.section === 'sales';
    const cat = card.pick.cat[r.key] || card.pick.all || r.cat, store = r.store ? L.storeName(r.store) : '';
    const name = r.label + (store ? ' · ' + store : '');
    return `<div class="yi-row${on ? ' on' : ''}" data-row="${esc(r.key)}">
      <label class="yi-name"><input type="checkbox" data-yi="tick" value="${esc(r.key)}"${on ? ' checked' : ''}${canEdit() ? '' : ' disabled'}><span><b>${esc(r.label)}</b>${store ? ` <span class="chip">${esc(store)}</span>` : ''}</span></label>
      <span class="yi-n">${r.lines.length.toLocaleString('en-US')}</span><span class="yi-amt">${money(r.cents)}</span>
      <div class="yi-more"><div class="small muted">${esc(r.why)}</div>
      ${on && canEdit() ? `<label class="yi-cat small">Category ${catSelect(cat, `data-yi="cat" data-row="${esc(r.key)}"`, 'Category for ' + name)}</label>` : ''}${lineList(card, r)}</div></div>`;
  }
  const HEAD = { sales: ['Looks like sales', 'Ticked. Take a tick off if it was not a sale.'], unsure: ['I’m not sure', 'Not ticked. Tick the ones that were sales.'], not: ['Not income', 'Not ticked. Tick by hand only if one really was a sale.'] };
  function sectionHtml(card, a, key) {
    const rows = a.rows.filter(r => r.section === key); if (!rows.length) return '';
    const n = rows.reduce((s, r) => s + r.lines.length, 0), total = rows.reduce((s, r) => s + r.cents, 0);
    const inner = `<p class="small muted yi-hint">${HEAD[key][1]}</p><div class="yi-cols small muted" aria-hidden="true"><span>Kind of deposit</span><span class="yi-n">Count</span><span class="yi-amt">Total</span></div>${rows.map(r => rowHtml(card, a, r)).join('')}`;
    const title = `<span>${HEAD[key][0]}</span><span class="yi-sum">${plural(n, 'deposit')} · ${money(total)}</span>`;
    return key === 'not' ? `<details class="yi-sec" data-yisec="${card.key}"${card.open ? ' open' : ''}><summary class="yi-h">${title}</summary>${inner}</details>`
      : `<div class="yi-sec"><h3 class="yi-h">${title}</h3>${inner}</div>`;
  }
  const entryList = list => `<ul class="yi-entries">${list.map(t => `<li><span>${esc(t.payee)} <span class="small muted">${esc((acc(t.categoryId) || {}).name || '')}${t.store && L.storeName(t.store) ? ' · ' + esc(L.storeName(t.store)) : ''}</span></span><b>${L.money(t.amount)}</b></li>`).join('')}</ul>`;
  const undoButton = p => `<button type="button" class="btn sm" data-act="yiUndo" data-from="${p.from}" data-to="${p.to}">Undo the income for ${esc(p.label)}</button>`;

  function draw(card) {
    if (card.book !== S().company) return '<p class="small muted">That table was for another company.</p>';
    if (card.done) return `<p class="small muted">Recorded from the table for ${esc(card.period.label)}. See below.</p>`;
    if (card.key !== newestCard) return `<p class="small muted">There is a newer income table below.</p>`;
    const a = Y.analyse(books(), card.period, L.today()), c = Y.compute(a, card.pick), label = card.period.label;
    card.shown = c.total;
    const top = `<p class="yi-title">Income for ${esc(label)}, from your bank deposits</p>
      <p class="small muted yi-warn">Card deposits arrive after the processor’s fee, and can include sales or occupancy tax you collected.<br>So this is what reached the bank, not gross sales. Your accountant may want it split.</p>`;
    const done = a.recorded.filter(t => t.yearInc);
    const before = [
      a.already.n ? `<p class="small">${plural(a.already.n, 'deposit')} (${money(a.already.cents)}) in these dates ${a.already.n === 1 ? 'is' : 'are'} already recorded as income and left out.</p>` : '',
      done.length ? `<details class="yi-done"><summary>Show the ${plural(done.length, 'income line')} recorded here before</summary>${entryList(done.slice().sort((x, y) => x.date.localeCompare(y.date)))}${canEdit() ? undoButton(card.period) : ''}</details>` : '',
      a.lost ? `<p class="small neg">${money(a.lost)} you had typed by hand was taken off, and that entry is deleted now. To count it, undo the income for ${esc(label)} and record it again.</p>` : '',
      a.moved ? `<p class="small neg">${plural(a.moved, 'deposit')} you recorded as income ${a.moved === 1 ? 'was' : 'were'} since moved out of Bank Deposits. Check that the income is still right.</p>` : ''
    ].join('');
    if (!a.rows.length) return `<div class="yi" data-yicard="${card.key}">${top}${before}<p><b>There is nothing new to record for ${esc(label)}.</b></p></div>`;
    const all = card.pick.all || a.category;
    const pickAll = canEdit() ? `<label class="yi-cat">Income category ${catSelect(all, 'data-yi="all"', 'Income category for everything')}</label>` : '';
    const handSum = a.hand.filter(h => !h.later).reduce((s, h) => s + h.left, 0);
    const hand = a.hand.length ? `<div class="yi-hand"><p><b>You already recorded ${money(handSum || a.hand.reduce((s, h) => s + h.left, 0))} by hand ${handSum ? 'in these dates' : 'later in the year'}.</b></p>
      <p class="small muted">Ticked ones are taken off, month by month, so they are not counted twice.</p>
      ${a.hand.map(h => `<label class="yi-h-row"><input type="checkbox" data-yi="hand" value="${esc(h.id)}"${(h.id in card.pick.hand ? card.pick.hand[h.id] : !h.later) ? ' checked' : ''}${canEdit() ? '' : ' disabled'}><span>${usDate(h.date)} · ${esc(h.payee)}${h.later ? ' <span class="muted">(dated after these months)</span>' : ''}</span><b>${money(h.left)}</b></label>`).join('')}</div>` : '';
    const months = c.months.length ? `<table class="yi-months"><caption>By month, what will be recorded</caption><tbody>${c.months.map(m => `<tr><td>${esc(Y.monthName(m[0]))}</td><td class="num">${money(m[1])}</td></tr>`).join('')}
      <tr class="yi-tot"><td>Total</td><td class="num">${money(c.total)}</td></tr></tbody></table>` : '';
    const notes = [c.off ? money(c.off) + ' typed by hand is taken off.' : '', c.trimmed ? 'The deposits account only has ' + money(a.allowed) + ' left for these dates, so ' + money(c.trimmed) + ' of the ticked deposits is not recorded.' : ''].filter(Boolean).join(' ');
    const button = !canEdit() ? '<p class="small muted">You can only view this company, so nothing can be recorded here.</p>'
      : c.total > 0 ? `<button type="button" class="btn primary yi-go" data-act="yiRecord" data-k="${card.key}">Record ${money(c.total)} as income (${esc(label)})</button><p class="small muted">Nothing changes until you press this. Your bank balance stays the same.</p>`
        : `<p><b>${c.selected ? 'Nothing is left to record from the ticked deposits.' : 'Nothing is ticked, so there is nothing to record.'}</b></p>`;
    return `<div class="yi" data-yicard="${card.key}">${top}${before}${pickAll}${['sales', 'unsure', 'not'].map(k => sectionHtml(card, a, k)).join('')}${hand}${months}${notes ? `<p class="small">${esc(notes)}</p>` : ''}${button}</div>`;
  }

  function table(p) {
    const key = 'y' + (++serial), card = { key, period: p, pick: { on: {}, cat: {}, hand: {}, all: '' }, book: S().company, open: false };
    CARDS[key] = card; newestCard = key;
    const m = { n: ST.stamp(), role: 'assistant', text: 'The app showed the bank deposits for ' + p.label + ' with a button to record them as income. Nothing is recorded until it is pressed.' };
    Object.defineProperty(m, 'html', { get: () => draw(card), enumerable: true });
    ST.chat.push(m);
  }
  // the card is redrawn where it is, so the chat does not jump
  function refresh(card, focus) {
    const el = document.querySelector(`[data-yicard="${card.key}"]`); if (!el) return L.render();
    el.outerHTML = draw(card);
    if (focus) { const next = Array.from(document.querySelectorAll(`[data-yicard="${card.key}"] [data-yi]`)).find(x => focus(x)); if (next) next.focus({ preventScroll: true }); }
  }
  document.addEventListener('change', e => {
    const el = e.target.closest && e.target.closest('[data-yi]'), box = el && el.closest('[data-yicard]'), card = box && CARDS[box.dataset.yicard];
    if (!card) return;
    const kind = el.dataset.yi, row = el.dataset.row || '', value = el.value;
    if (kind === 'tick') card.pick.on[value] = el.checked;
    if (kind === 'hand') card.pick.hand[value] = el.checked;
    if (kind === 'cat') card.pick.cat[row] = value;
    if (kind === 'all') { card.pick.all = value; card.pick.cat = {}; }
    refresh(card, x => x.dataset.yi === kind && (x.dataset.row || '') === row && (kind === 'cat' || kind === 'all' || x.value === value));
  });
  document.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.yisec && CARDS[d.dataset.yisec]) CARDS[d.dataset.yisec].open = d.open; }, true);

  // ---------------- asking, recording ----------------
  function toChat() { ST.tab = 'chat'; if (L.view !== 'ai') L.go('ai'); }
  function ask(q) {
    CL.pushUser(q);
    const list = Y.choices(L.today(), Y.openYears(books()));
    const picks = list.map(c => { const k = 'p' + (++serial); CARDS[k] = { period: c.period, book: S().company }; return `<button type="button" class="btn sm" data-act="yiPeriod" data-k="${k}">${esc(c.label)}</button>`; }).join('');
    CL.reply(`<p>For which months should I record the income?</p><div class="bk-btns">${picks}</div><p class="small muted">Or type it, like “record income through October”.</p>`, 'For which months should I record the income?');
    CL.redraw();
  }
  function show(q, p) {
    CL.pushUser(q);
    if (p.from > L.today()) CL.reply('<p>' + esc(p.label) + ' has not started yet, so there are no deposits to record.</p>');
    else table(p);
    CL.redraw();
  }
  acts.yiPeriod = b => { const k = CARDS[b.dataset.k]; if (k && k.book === S().company) show(b.textContent, k.period); };
  acts.yiStart = () => { toChat(); ask('Record income'); };

  acts.yiRecord = b => {
    const card = CARDS[b.dataset.k], d = dep();
    if (!card || card.done || card.book !== S().company || !canEdit() || !d) return;
    const a = Y.analyse(books(), card.period, L.today()), c = Y.compute(a, card.pick);
    if (c.total !== card.shown) { refresh(card); L.toast('The books changed. Look at the table again, then press the button.'); return; }
    if (!c.total) return;
    let fallback = '';
    if (c.entries.some(e => !acc(e.categoryId))) {
      const have = S().accounts.find(x => x.type === 'income' && x.name === 'Sales');
      if (have) { have.archived = false; fallback = have.id; } else { fallback = L.uid(); S().accounts.push({ id: fallback, name: 'Sales', type: 'income', detail: 'other', sys: '' }); }
    }
    const run = 'yr' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at = Date.now();
    const made = c.entries.map((e, i) => Object.assign({ id: L.uid(), seq: at + i, source: 'income', accountId: d.id }, e,
      { categoryId: acc(e.categoryId) ? e.categoryId : fallback, yearInc: Object.assign({ run, at }, e.yearInc) }));
    S().txns.push(...made);
    L.save(); L.updateBadge();
    card.done = run;
    const year = card.period.from.slice(0, 4), say = 'Recorded ' + money(c.total) + '. ' + profitSays(year);
    CL.pushUser('Record ' + money(c.total) + ' as income (' + card.period.label + ')');
    const m = CL.reply(`<div class="yi-after"><p><b>${esc(say)}</b></p>
      <div class="bk-btns"><button type="button" class="btn sm" data-act="yiPL" data-year="${year}">See the Profit &amp; Loss</button><button type="button" class="btn sm" data-act="yiUndo" data-run="${run}">Undo</button></div>
      <details><summary>Show the ${plural(made.length, 'income line')}</summary>${entryList(made)}</details></div>`, say);
    BK.yearLast = { run, n: m.n, book: S() };
    CL.setSubject(made.map(t => t.id));
    CL.redraw();
  };
  acts.yiPL = b => {
    const [from, to] = yearRange(b.dataset.year);
    Object.assign(L.viewState.reports, { tab: 'pl', range: 'custom', from, to, store: 'all' });
    L.go('reports');
  };

  // ---------------- undo: the bank lines were never changed, so removing the added lines puts everything back exactly ----------------
  function remove(list, none) {
    if (!canEdit()) { CL.reply('<p>Nothing was changed: you can only view this company.</p>'); return; }
    if (!list.length) { CL.reply('<p>' + esc(none) + '</p>'); return; }
    const ids = new Set(list.map(t => t.id)), total = list.reduce((s, t) => s + Math.round(t.amount * 100), 0);
    const years = Array.from(new Set(list.map(t => t.date.slice(0, 4)))).sort();
    S().txns = S().txns.filter(t => !ids.has(t.id));
    if (L.viewState.register.sel) ids.forEach(id => L.viewState.register.sel.delete(id));
    L.save(); L.updateBadge();
    BK.yearLast = null;
    Object.values(CARDS).forEach(c => { if (c.done && list.some(t => t.yearInc.run === c.done)) c.done = ''; });
    const say = 'Undone. I removed ' + plural(list.length, 'income line') + ' (' + money(total) + '). Your bank lines did not change. ' + years.map(profitSays).join(' ');
    CL.reply('<p>' + esc(say) + '</p>', say);
  }
  const NONE = 'I find no income that was recorded from the deposits this way, so I removed nothing. Income you typed yourself is not touched; delete it on Transactions.';
  acts.yiUndo = b => {
    const { run, from, to } = b.dataset;
    toChat(); CL.pushUser(b.textContent);
    remove(mine().filter(t => (run ? t.yearInc.run === run : t.date >= from && t.date <= to)), 'That was already undone.');
    CL.redraw();
  };
  function undoTyped(q, p) {
    CL.pushUser(q);
    let list = mine();
    if (p) list = list.filter(t => t.date >= p.from && t.date <= p.to);
    else if (list.length) { const last = list.reduce((m, t) => ((t.yearInc.at || 0) > (m.yearInc.at || 0) ? t : m)); list = list.filter(t => t.yearInc.run === last.yearInc.run); }
    remove(list, p ? 'I find no income recorded from deposits for ' + p.label + '. Income you typed yourself is not touched; delete it on Transactions.' : NONE);
    CL.redraw();
  }
  // the button offered when someone types only "undo" (askbooks.js)
  ST.yearUndoButtons = () => Array.from(new Set(mine().map(t => t.date.slice(0, 4)))).sort().map(y => undoButton({ from: y + '-01-01', to: y + '-12-31', label: y })).join('');

  // ---------------- what is typed: this sees it first ----------------
  const justRecorded = () => {
    const u = BK.yearLast; if (!u || u.book !== S()) return false;
    return !ST.chat.some(m => m.n > u.n) && !BK.msgs.some(m => m.n > u.n);
  };
  function handle(q) {
    if (!q || ST.asking) return false;
    const s = q.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (/^(?:please )?undo(?: that| it| this)?$/.test(s) && justRecorded()) { undoTyped(q, null); return true; }
    const u = Y.parse(q, L.today()); if (!u) return false;
    if (u.kind === 'undo') undoTyped(q, u.period);
    else if (u.period) show(q, u.period);
    else ask(q);
    return true;
  }
  const baseAsk = acts.aiAsk, baseEx = acts.aiEx;
  acts.aiAsk = (...args) => { const el = document.querySelector('#askQ'); if (handle(el ? el.value.trim() : '')) return; return baseAsk(...args); };
  acts.aiEx = b => { if (!handle(b.textContent.trim())) return baseEx(b); };

  // ---------------- "what is left", the month-end check, the deposits register ----------------
  // after income was recorded from deposits, lines already covered (and ones that are not income) are no longer "not recorded"
  ST.depositsWaiting = () => { const w = Y.waiting(books()); return w && { total: w.cents / 100, ids: new Set(w.ids) }; };
  // money that came into the bank and is not on the Profit & Loss yet
  const openIncome = () => {
    const d = dep(); if (!d || !canEdit()) return 0;
    const w = ST.depositsWaiting(), v = w ? w.total : C.natural(d, C.debits(L.live().concat(L.journals()))[d.id]);
    return v >= 1 ? v : 0;
  };
  ST.incomeChip = () => (openIncome() ? '<button type="button" class="ac-chip" data-act="yiStart">Record my income</button>' : '');
  const baseReports = views.reports;
  views.reports = () => {
    const html = baseReports(), v = L.viewState.reports.tab === 'pl' ? openIncome() : 0; if (!v) return html;
    const i = html.indexOf('<div class="panel report'); if (i < 0) return html;
    return html.slice(0, i) + `<div class="notice yi-pl">${L.money(v)} of bank deposits (all dates) is not recorded as income yet, so this report can show too little income. <button type="button" class="btn sm primary" data-act="yiStart">Record my income</button></div>` + html.slice(i);
  };
  const baseReg = views.register;
  views.register = () => {
    const html = baseReg(), d = dep();
    if (!d || L.viewState.register.acct !== d.id || !canEdit()) return html;
    const i = html.indexOf('<div class="notice">Bank deposits land here'); if (i < 0) return html;
    return html.slice(0, i) + `<div class="toolbar yi-reg"><button type="button" class="btn primary" data-act="yiStart">Record as income</button>${ST.yearUndoButtons()}</div>` + html.slice(i);
  };

  const css = document.createElement('style');
  css.textContent = `
  .ac .msg.a:has(.yi){justify-self:stretch;max-width:100%}
  .yi{container-type:inline-size}
  .yi-pl{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:space-between;max-width:760px;margin:0 auto 12px}
  @media print{.yi-pl{display:none}}
  .yi p{margin:0 0 6px}
  .yi .yi-title{font-weight:600;font-size:15px}
  .yi-cat{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;margin:6px 0}
  .yi-cat select{min-width:0;max-width:100%;width:auto;min-height:36px}
  .yi-sec{margin:10px 0 0}
  .yi .yi-h{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 12px;font-size:14px;font-weight:600;margin:0;padding:6px 0;border-bottom:1px solid var(--line)}
  .yi summary.yi-h{display:list-item;cursor:pointer;min-height:36px}
  .yi summary.yi-h .yi-sum{float:right}
  .yi-sum{font-weight:400;color:var(--muted)}
  .yi .yi-hint{margin:4px 0}
  .yi-cols,.yi-row{display:grid;grid-template-columns:minmax(0,1fr) 56px minmax(96px,auto);gap:0 10px;align-items:center}
  .yi-row{border-bottom:1px solid var(--line);padding:4px 0 6px}
  .yi-name{display:flex;gap:8px;align-items:center;min-height:36px;min-width:0;overflow-wrap:anywhere;cursor:pointer}
  .yi input[type=checkbox]{width:18px;height:18px;flex:none;margin:0}
  .yi-n,.yi-amt{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  .yi-amt{font-weight:600}
  .yi-more{grid-column:1/-1;padding-left:26px;min-width:0}
  .yi-more .yi-cat{margin:4px 0 0}
  .yi-hand{margin:12px 0 0;border:1px solid var(--line);border-radius:8px;padding:8px 10px}
  .yi-h-row{display:flex;gap:8px;align-items:center;min-height:36px}
  .yi-h-row span{flex:1;min-width:0;overflow-wrap:anywhere}
  .yi-h-row b,.yi-entries b{white-space:nowrap}
  table.yi-months{width:100%;border-collapse:collapse;font-size:13px;margin:12px 0 8px}
  .yi-months caption{text-align:left;font-weight:600;padding:0 0 4px}
  .yi-months td{padding:3px 0;border-bottom:1px solid var(--line)}
  .yi-months td.num{text-align:right}
  .yi-months .yi-tot td{font-weight:700;border-bottom:0}
  .yi .yi-go{min-height:44px;white-space:normal;margin:0 0 4px}
  .yi summary,.yi-after summary{cursor:pointer;min-height:32px}
  .yi-entries{list-style:none;margin:4px 0 8px;padding:0;max-height:240px;overflow:auto;font-size:13px}
  .yi-entries li{display:flex;justify-content:space-between;gap:12px;padding:3px 0;border-bottom:1px solid var(--line)}
  .yi-entries li span{min-width:0;overflow-wrap:anywhere}
  .yi-after p{margin:0}.yi-after .bk-btns{margin:8px 0}
  .yi-reg{margin:0 0 10px}
  @container (max-width:420px){.yi-cols,.yi-row{grid-template-columns:minmax(0,1fr) 36px minmax(88px,auto);gap:0 8px}.yi-more{padding-left:0}}`;
  document.head.appendChild(css);
})();
