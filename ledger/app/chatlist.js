/* Ledger Desk AI chat: "show me those payments" answered with a real table made here from the books, never by the AI.
   Keeps "what we are talking about" (the question card on screen, the last table, the last answer's matches, the Do my books card),
   and handles the follow-ups: only September, how much is that, why is it there, what is this, put them under Utilities.
   The rules for reading the words are in chatlist-rules.js. Changes go through aitasks.js, which asks first. Loaded by bridge.js. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, R = window.LedgerChatRules;
  if (!L || !R || !L.viewState.ai) return;
  const { C, acts, views, esc, money, usDate, acc } = L;
  const ST = L.viewState.ai, S = () => L.S, CP = window.LedgerCardPay;
  const PAGE = 25;
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const today = () => L.today ? L.today() : new Date().toISOString().slice(0, 10);
  const vocab = () => R.makeVocab(S().accounts, S().txns);
  const isCardPay = t => !!CP && CP.isCardPay(t, acc(t.accountId) || {});
  const ctx = () => ({ acc: new Map(S().accounts.map(a => [a.id, a])), isUncat: L.isUncat, isCardPay });
  const find = f => R.apply(f, S().txns, ctx());
  const linesOf = ids => { const by = new Map(S().txns.map(t => [t.id, t])); return ids.map(id => by.get(id)).filter(Boolean); };

  // ---------------- what we are talking about ----------------
  // the newest of these wins: { n: place in the chat, ids, filter (when it came from one), company }
  let subject = null, seenCard = null, seenDb = null;
  const here = x => (x && x.company === S().company && linesOf(x.ids).length ? x : null);
  function setSubject(ids, filter, base) {
    if (!ids.length) return;
    subject = { n: ST.stamp(), ids: ids.slice(), filter: filter || null, base: base || null, company: S().company };
  }
  const cardIds = x => (!x ? [] : x.ids ? x.ids : x.type === 'doc' ? x.matches : x.tid ? [x.tid] : []);
  function noteCard() {
    const BK = ST.bk, x = BK && BK.cur, ids = cardIds(x);
    if (ids.length) seenCard = { n: BK.curN || 0, ids: ids.slice(), company: S().company, filter: null };
  }
  function current() {
    noteCard();
    const DB = window.LedgerDoBooks;
    if (DB && DB.dlg && DB.dlg.open && DB.current) { const ids = DB.current(); if (ids.length) return { ids, filter: null, company: S().company, n: Infinity }; }
    return [here(subject), here(seenCard), here(seenDb)].filter(Boolean).sort((a, b) => b.n - a.n)[0] || null;
  }
  ST.matched = ids => setSubject(ids);   // aitasks.js: the lines it just listed
  ST.subject = () => { const x = current(); return x ? x.ids.slice() : []; };
  if (window.LedgerDoBooks && window.LedgerDoBooks.dlg) window.LedgerDoBooks.dlg.addEventListener('close', () => {
    const ids = window.LedgerDoBooks.current ? window.LedgerDoBooks.current() : [];
    if (ids.length) seenDb = { n: ST.stamp(), ids, company: S().company, filter: null };
  });

  // ---------------- drawing ----------------
  // the card's own line waits for its bank; the bank's line waits for its card
  const waitsFor = t => (CP.isCard(acc(t.accountId)) ? 'bank' : 'card');
  const catName = t => !L.isUncat(t) ? (acc(t.categoryId) || {}).name || '' : isCardPay(t) ? 'Card payment: which ' + waitsFor(t) + '?' : 'Uncategorized';
  function totals(ts) {
    const out = -ts.filter(t => t.amount < 0).reduce((a, t) => a + t.amount, 0), inn = ts.filter(t => t.amount > 0).reduce((a, t) => a + t.amount, 0);
    if (ts.length && ts.every(t => isCardPay(t))) return `<b>${money(out + inn)}</b> in card payments`;
    if (out && inn) return `money out <b>${money(out)}</b> · money in <b>${money(inn)}</b>`;
    return inn ? `money in <b>${money(inn)}</b>` : `money out <b>${money(out)}</b>`;
  }
  function table(k) {
    const ts = linesOf(k.ids);
    if (!ts.length) return `<p class="cl-say">${k.say}</p><p class="small muted">Those lines are not in the books any more.</p>`;
    const shown = k.all ? ts : ts.slice(0, PAGE), memos = ts.some(t => t.memo && t.memo !== t.payee);
    const row = t => `<tr data-act="clRow" data-id="${esc(t.id)}"${t.ignored ? ' class="ignored"' : ''}>
      <td class="cl-d">${usDate(t.date)}</td>
      <td class="cl-p"><button type="button" class="cl-open" data-act="clRow" data-id="${esc(t.id)}">${esc(t.payee || '(no name)')}</button></td>
      ${memos ? `<td class="cl-m">${t.memo && t.memo !== t.payee ? esc(t.memo.slice(0, 90)) : ''}</td>` : ''}
      <td class="cl-a">${esc((acc(t.accountId) || {}).name || '')}</td>
      <td class="cl-c">${esc(catName(t))}</td>
      <td class="cl-n num${t.amount > 0 ? ' pos' : ''}">${money(t.amount)}</td></tr>`;
    return `<p class="cl-say">${k.say}</p>${k.note ? `<p class="small muted cl-note">${k.note}</p>` : ''}
      <div class="cl-sum"><span>${plural(ts.length, 'transaction')}</span><span>${totals(ts)}</span></div>
      <div class="cl-scroll"><table class="cl-t"><thead><tr><th>Date</th><th>Payee</th>${memos ? '<th>Memo</th>' : ''}<th>Account</th><th>Category</th><th class="num">Amount</th></tr></thead>
      <tbody>${shown.map(row).join('')}</tbody></table></div>
      <div class="bk-btns">${ts.length > shown.length ? `<button type="button" class="btn sm" data-act="clAll" data-k="${k.key}">Show all ${ts.length}</button>` : ''}<button type="button" class="btn sm" data-act="clGo" data-k="${k.key}">Open in Transactions</button></div>`;
  }
  const LISTS = {};
  function pushUser(q) {
    ST.chat.push({ n: ST.stamp(), role: 'user', text: q });
    const el = document.querySelector('#askQ'); if (el) el.value = ''; ST.draft = '';
  }
  function reply(html, text) { const m = { n: ST.stamp(), role: 'assistant', html, text: text || html.replace(/<[^>]+>/g, ' ') }; ST.chat.push(m); return m; }
  // the table is drawn from the books every time, so an edit shows at once
  function showTable(ids, say, label, sorted, note) {
    if (!sorted) ids = linesOf(ids).sort((a, b) => b.date.localeCompare(a.date) || (b.seq || 0) - (a.seq || 0)).map(t => t.id);   // newest first
    const key = 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const k = LISTS[key] = { key, ids: ids.slice(), all: false, say: esc(say), note: note ? esc(note) : '', label };
    const m = { n: ST.stamp(), role: 'assistant', text: 'The app showed a table of ' + plural(ids.length, 'transaction') + (label ? ' (' + label + ')' : '') + '.' };
    Object.defineProperty(m, 'html', { get: () => `<div class="cl">${table(k)}</div>`, enumerable: true });
    ST.chat.push(m);
  }
  function redraw() {
    L.render();
    // the new answer in view: its top, when it is taller than the chat
    setTimeout(() => {
      const c = document.querySelector('#chat'); if (!c) return;
      const all = c.querySelectorAll(':scope > .msg'), last = all[all.length - 1], mine = all[all.length - 2];
      c.scrollTop = c.scrollHeight;
      if (last && last.offsetHeight > c.clientHeight - 60) c.scrollTop += (mine || last).getBoundingClientRect().top - c.getBoundingClientRect().top - 4;
    }, 40);
  }

  acts.clAll = b => { const k = LISTS[b.dataset.k]; if (!k) return; k.all = true; L.render(); };
  acts.clRow = b => { const t = S().txns.find(x => x.id === b.dataset.id); if (t) L.txnModal(t); };
  function openRegister(ids, label) {
    const ts = linesOf(ids);
    Object.assign(L.viewState.register, { acct: 'all', q: '', range: 'all', from: '', to: '', uncat: false, dir: '', full: false, store: 'all', limit: 300, showIgn: ts.some(t => t.ignored),
      only: { ids: new Set(ids), label: label || '', key: 'all||||false' } });
    if (L.viewState.register.sel) L.viewState.register.sel.clear();
    L.go('register');
  }
  ST.openOnly = openRegister;
  acts.clGo = b => { const k = LISTS[b.dataset.k]; if (k) openRegister(k.ids, k.label); };
  acts.clUnfilter = () => { L.viewState.register.only = null; L.render(); };
  const baseReg = views.register;
  views.register = () => {
    const html = baseReg(), o = L.viewState.register.only;
    if (!o) return html;
    return `<div class="notice cl-only">Showing only the ${plural(o.ids.size, 'transaction')} ${o.label === 'receipts just filed' ? 'filed from your receipts' : 'from the chat' + (o.label ? ': ' + esc(o.label) : '')}. <button type="button" class="link" data-act="clUnfilter">Show all transactions</button></div>` + html;
  };
  // opening Transactions from the menu shows everything again
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#nav [data-view="register"], #mobileNav [data-mobile-view="register"]')) L.viewState.register.only = null; }, true);

  // ---------------- answering ----------------
  function askWhich(q) {
    pushUser(q);
    const pick = [['this month', 'This month'], ['uncategorized transactions', 'Uncategorized'], ['card payments', 'Card payments'], ['last 25 transactions', 'The newest 25']];
    reply(`<p>Which transactions do you mean?</p><div class="bk-btns">${pick.map(p => `<button type="button" class="btn sm" data-act="clPick" data-q="${p[0]}">${p[1]}</button>`).join('')}</div><p class="small muted">Or type a name, a month or an amount.</p>`, 'Which transactions do you mean?');
    redraw();
  }
  acts.clPick = b => {
    const f = R.parseFilter(b.dataset.q, vocab(), today()), hits = find(f).hits;
    pushUser(b.textContent);
    if (!hits.length) reply('<p>There are none.</p>'); else { setSubject(hits.map(t => t.id), f); showTable(subject.ids, 'Here they are.', R.describe(f, vocab())); }
    redraw();
  };
  const sayFound = (f, v, loose) => { const d = R.describe(f, v); return loose ? 'No exact match, so here is the closest: ' + d + '.' : d ? 'Here is what I found: ' + d + '.' : 'Here they are.'; };

  // the lines a follow-up is about, narrowed by any new words ("only September")
  function narrowed(u, x) {
    if (R.empty(u.filter)) return { ids: x.ids, filter: x.filter, base: x.base };
    if (x.filter) { const f = R.merge(x.filter, u.filter), h = find(f).hits; return h.length ? { ids: h.map(t => t.id), filter: f } : { ids: [], filter: f }; }
    const base = x.base || x.ids, f = Object.assign({}, u.filter);
    // only what was pointed at, wherever it is filed
    const set = new Set(base), h = R.apply(Object.assign(f, { opening: f.opening }), linesOf(base).map(t => Object.assign({}, t, { ignored: false, matchOf: undefined })), ctx()).hits;
    return { ids: h.map(t => t.id).filter(id => set.has(id)), filter: null, base };
  }

  function list(q, u, x) {
    const v = vocab();
    if (u.every) { const h = find({}).hits; setSubject(h.map(t => t.id), {}); pushUser(q); showTable(subject.ids, 'All transactions, newest first.', ''); return redraw(); }
    if (u.ref || u.refine) {
      if (!x) {
        // nothing pointed at yet: new words stand by themselves; else ask
        if (R.empty(u.filter)) return askWhich(q);
      } else {
        const n = narrowed(u, x);
        if (n.ids.length) {
          setSubject(n.ids, n.filter, n.base);
          pushUser(q);
          const d = n.filter ? R.describe(n.filter, v) : R.empty(u.filter) ? '' : R.describe(u.filter, v);
          showTable(n.ids, d ? 'Here is what I found: ' + d + '.' : n.ids.length === 1 ? 'Here it is.' : 'Here they are.', d, !!(n.filter && n.filter.sort));
          return redraw();
        }
        // "those Home Depot ones" when they are not among them: look in all the books
        if (!u.filter.groups && !u.filter.category && !u.filter.account) { pushUser(q); reply(`<p>None of those match ${esc(R.describe(u.filter, v))}.</p>`); return redraw(); }
      }
    }
    const r = find(u.filter);
    pushUser(q);
    if (!r.hits.length) reply(`<p>I found no transactions for ${esc(R.describe(u.filter, v) || 'that')}.</p><p class="small muted">Check the spelling, or try a month or an amount.</p>`);
    else { setSubject(r.hits.map(t => t.id), u.filter); showTable(subject.ids, sayFound(u.filter, v, r.loose), R.describe(u.filter, v), !!u.filter.sort); }
    redraw();
  }

  function total(q, u, x) {
    const v = vocab();
    let ids, filter = null, base = null;
    if (u.ref || u.refine || R.empty(u.filter)) {
      if (!x) { if (R.empty(u.filter)) return askWhich(q); filter = u.filter; ids = find(filter).hits.map(t => t.id); }
      else ({ ids, filter, base } = narrowed(u, x));
    } else { filter = u.filter; ids = find(filter).hits.map(t => t.id); }
    pushUser(q);
    const ts = linesOf(ids), d = filter && !R.empty(filter) ? R.describe(filter, v) : '';
    if (!ts.length) { reply(`<p>I found no transactions for ${esc(d || 'that')}.</p>`); return redraw(); }
    setSubject(ids, filter, base);
    const dates = ts.map(t => t.date).sort();
    showTable(ids, plural(ts.length, 'transaction') + (d ? (/^(?:on|under|paid|in|since|from|between|over|for|before|after) /.test(d) ? ' ' : ' for ') + d : '') + (dates.length > 1 ? ', ' + usDate(dates[0]) + ' to ' + usDate(dates[dates.length - 1]) : '') + '.', d);
    redraw();
  }

  // why a line is where it is, from what the books kept
  function reason(t) {
    const cat = acc(t.categoryId) || {};
    if (L.isUncat(t)) return isCardPay(t) ? 'It is a card payment. I don\'t know yet which ' + (waitsFor(t) === 'bank' ? 'bank account paid it.' : 'card it paid.') : 'It has no category yet.';
    if (t.why) return t.why + '.';
    if (t.transferWith) return 'It is matched with the other side of a transfer between your own accounts.';
    if (t.cardAuto) return 'It was recognized as a card payment.';
    if (t.source === 'opening') return 'It is the opening balance of that account.';
    const rule = C.matchRule(S().rules || [], t);
    if (rule && rule.categoryId === t.categoryId) return 'Your Bank Rule "' + rule.match + '" puts it there.';
    const k = C.normPayee(t.payee), others = S().txns.filter(y => y !== t && !y.ignored && y.categoryId === t.categoryId && C.normPayee(y.payee) === k).length;
    if (others) return 'The same as ' + plural(others, 'other line') + ' from this payee.';
    return 'No reason was saved. It was chosen by hand or came with an import into ' + (cat.name || 'that category') + '.';
  }
  function why(q, x) {
    if (!x) return askWhich(q);
    const ts = linesOf(x.ids), groups = new Map();
    ts.forEach(t => { const k = catName(t) + '|' + reason(t); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); });
    pushUser(q);
    const items = Array.from(groups.values()).slice(0, 5).map(g => `<li><b>${esc(g[0].payee)}</b>${g.length > 1 ? ' and ' + plural(g.length - 1, 'other') : ', ' + usDate(g[0].date)}: ${L.isUncat(g[0]) ? '' : 'under <b>' + esc(catName(g[0])) + '</b>. '}${esc(reason(g[0]))}</li>`).join('');
    reply(`<div class="cl-md"><ul>${items}</ul>${groups.size > 5 ? '<p class="small muted">And more. Ask about one payee to see its reason.</p>' : ''}</div>`);
    redraw();
  }

  // what the books say about the lines, then what the payee is (window.LedgerPayeeAbout, payeeabout.js)
  async function what(q, x) {
    const ts = linesOf(x.ids), by = new Map();
    ts.forEach(t => { if (!by.has(t.payee)) by.set(t.payee, []); by.get(t.payee).push(t); });
    const groups = Array.from(by.entries()).slice(0, 3), names = groups.map(g => g[0]);
    pushUser(q);
    const facts = ([name, g]) => {
      const t = g[0];
      return `<b>${esc(name)}</b>: ${g.length > 1 ? plural(g.length, 'transaction') + ', the newest on ' : ''}${usDate(t.date)}, ${money(t.amount)}, ${esc((acc(t.accountId) || {}).name || '')}, ${esc(catName(t))}.${t.memo && t.memo !== t.payee ? ' Memo: ' + esc(t.memo.slice(0, 120)) + '.' : ''}`;
    };
    const draw = about => `<div class="cl-md"><ul>${groups.map((g, i) => `<li>${facts(g)}${about ? about(i) : ''}</li>`).join('')}</ul>${by.size > 3 ? '<p class="small muted">And more payees. Ask about one by name.</p>' : ''}</div>`;
    const msg = reply(draw(), 'About ' + names.join(', ') + '.');
    setSubject(x.ids, x.filter, x.base);
    redraw();
    if (typeof window.LedgerPayeeAbout !== 'function') return;
    let found; try { found = await window.LedgerPayeeAbout(names); } catch (e) { return; }   // what the books know is already shown
    msg.html = draw(i => {
      const a = (found || [])[i]; if (!a) return '';
      if (!a.what) return a.why ? `<div class="small muted">${esc(a.why)}</div>` : '';
      const url = /^https?:\/\//i.test(a.url || '') ? a.url : '';
      return `<div>${a.agency ? 'This is <b>' + esc(a.agency) + '</b>. ' : ''}${esc(a.what)}${a.why ? ' ' + esc(a.why) : ''}${a.from === 'books' ? ' <span class="muted">Looked up before.</span>' : a.from === 'web' ? ' <span class="muted">Found on the internet.</span>' : ''}${url ? ` <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(a.site || url)}</a>` : ''}</div>`;
    });
    msg.text = 'About ' + names.join(', ') + '. ' + (found || []).map(a => a && a.what).filter(Boolean).join(' ');
    redraw();
  }

  function change(q, u, x) {
    const p = window.LedgerTasks && window.LedgerTasks.parse(u.command);
    if (!p || p.error) return false;   // no category by that name: the words go where they went before
    if (!x) { askWhich(q); return true; }
    if (!ST.propose) return false;
    ST.propose(q, p, x.ids);
    return true;
  }

  // ---------------- a harder one: the AI gives only a filter, which is checked; the table is still made here ----------------
  async function viaAI(q, u) {
    const v = vocab();
    const none = () => { reply(`<p>I found no transactions for ${esc(R.describe(u.filter, v) || 'that')}.</p><p class="small muted">Try the name as the bank writes it, a month or an amount.</p>`); redraw(); };
    const on = ST.status && ST.status.ok && ST.status.hasText && !ST.asking;
    if (!on || (window.LedgerAI && !(await window.LedgerAI.ready()))) { pushUser(q); return none(); }
    pushUser(q); ST.asking = true; redraw();
    let f = null;
    try {
      const count = {}; S().txns.forEach(t => { if (!t.ignored && t.source !== 'opening') count[t.payee] = (count[t.payee] || 0) + 1; });
      const context = ['Today is ' + today() + '.', 'CATEGORIES: ' + v.cats.filter(a => a.type !== 'asset' && a.type !== 'liability').map(a => a.name).join(' | '),
        'ACCOUNTS: ' + L.registers().map(a => a.name).join(' | '), 'PAYEES: ' + Object.keys(count).sort((a, b) => count[b] - count[a]).slice(0, 400).join(' | ')].join('\n');
      const r = await SV.post('/api/ai/ask', { question: (R.AI_QUESTION + q).slice(0, 1000), context, history: [] });
      f = R.fromAI(r.answer, v);
    } catch (e) { /* said below */ }
    ST.asking = false;
    if (!f) return none();
    const h = find(f).hits;
    if (!h.length) return none();
    setSubject(h.map(t => t.id), f);
    showTable(subject.ids, 'This is how I understood it: ' + R.describe(f, v) + '.', R.describe(f, v));
    redraw();
  }

  ST.cl = { showTable, reply, pushUser, redraw, setSubject, why };   // askbooks.js

  // -> true when the words are answered here
  function handle(q) {
    if (!(ST.bk && ST.bk.cur) && ST.openReport && ST.openReport(q)) return true;
    const u = R.understand(q, vocab(), today()); if (!u) return false;
    const BK = ST.bk, card = BK && BK.cur, x = current();
    const takesWords = card && ['group', 'doc'].includes(card.type);
    if (u.bare && takesWords) return false;   // half a sentence while a question is open is its answer
    if (card && card.type === 'pdfstmt' && u.type === 'list' && u.ref && R.empty(u.filter) && (!x || x.n < (BK.curN || 0))) {
      pushUser(q); reply('<p>These are on the statement and not in the books yet.</p>'); redraw(); if (acts.bkStShow) acts.bkStShow(); return true;
    }
    // a long sentence about nothing in the books ("find me a way to lower our costs") is a question for the AI, not a search
    if (u.type === 'list' && u.unknown.length && !u.ref && q.split(/\s+/).length > 6 && !/\b(transactions?|payments?|charges?|deposits?|checks|purchases)\b/i.test(q) && !/^(?:(?:please|can you|could you) )?(?:show|list|let me see|pull up)\b/i.test(q)) return false;
    // "what is <payee>" whose bank name has "payments" or the like in it is payeeabout.js's question, not a list
    if (u.type === 'list' && !u.ref && /^(?:what|who)(?: is|'s|’s)\s+(?!(?:the|our|my|all|in|on)\b)/i.test(q) && ST.payeeAbout && ST.payeeAbout.asked(q)) return false;
    if (u.type === 'change') return change(q, u, x);
    if (u.type === 'why') why(q, x);
    else if (u.type === 'what') { if (!x && ST.payeeAbout && ST.payeeAbout.asked(q)) return false; if (x) what(q, x); else askWhich(q); }
    else if (u.type === 'total') total(q, u, x);
    else if (u.unknown.length && !u.ref) viaAI(q, u);
    else list(q, u, x);
    return true;
  }

  // a confirmed change may have answered the open question too
  const baseGo = acts.taskGo;
  acts.taskGo = b => { baseGo(b); if (ST.bkDropDone) ST.bkDropDone(); };

  const baseAsk = acts.aiAsk, baseEx = acts.aiEx;
  acts.aiAsk = () => {
    const el = document.querySelector('#askQ'), q = el ? el.value.trim() : '';
    if (q && handle(q)) return;
    if (q) {
      noteCard();
      // "what is <name>" (payeeabout.js): "show me those" then means that payee's lines
      const name = ST.payeeAbout && ST.payeeAbout.asked(q);
      if (name) setSubject(find({}).hits.filter(t => t.payee === name).map(t => t.id));
    }
    baseAsk();
  };
  acts.aiEx = b => { if (!handle(b.textContent.trim())) baseEx(b); };
  const baseClear = acts.aiClearAll;
  acts.aiClearAll = () => { subject = seenCard = seenDb = null; if (baseClear) baseClear(); };
  const baseView = ST.tabViews && ST.tabViews.chat;
  if (baseView) ST.tabViews.chat = o => { noteCard(); return baseView(o); };

  // ---------------- what the AI is given, and what its answer was about ----------------
  // the lines being looked at, and what is known about their payees
  ST.ctxSubject = () => {
    const x = current(); if (!x) return '';
    const ts = linesOf(x.ids), info = S().payeeInfo || {};
    const known = Array.from(new Set(ts.map(t => C.normPayee(t.payee)))).filter(k => info[k] && info[k].what).slice(0, 15).map(k => (info[k].name || k) + ': ' + String(info[k].what).slice(0, 200));
    return '\nWHAT THE PERSON IS LOOKING AT ("that", "those", "it" mean these ' + ts.length + ' transactions' + (ts.length > 40 ? ', 40 listed' : '') + '):\n' +
      ts.slice(0, 40).map(t => t.date + ' | ' + ((acc(t.accountId) || {}).name || '') + ' | ' + t.payee + (t.memo ? ' (' + t.memo.slice(0, 60) + ')' : '') + ' | ' + catName(t) + ' | ' + t.amount.toFixed(2)).join('\n') +
      (known.length ? '\nWHAT IS KNOWN ABOUT THESE PAYEES:\n' + known.join('\n') : '') + '\n';
  };
  // after an AI answer: the lines the question named, else those of the payees the answer named
  ST.answered = (q, answer) => {
    const v = vocab(), f = R.parseFilter(q, v, today());
    delete f.sort; delete f.limit; delete f.dir;
    if (!R.empty(f) && !R.unknownWords(f, v).length && (f.groups || f.category || f.account || f.paidTo || f.cardPay || f.checks || f.uncat)) {
      const h = find(f).hits; if (h.length) return setSubject(h.map(t => t.id), f);
    }
    const said = ' ' + R.tokens(answer).join(' ') + ' ';
    const h = find(f.from || f.to ? { from: f.from, to: f.to, dateLabel: f.dateLabel } : {}).hits.filter(t => { const k = R.tokens(C.normPayee(t.payee)).join(' '); return k.length > 3 && said.includes(' ' + k + ' '); });
    if (h.length) setSubject(h.map(t => t.id));
  };

  const css = document.createElement('style');
  css.textContent = `
  .ac .msg.a:has(.cl){justify-self:stretch;max-width:100%}
  .cl{container-type:inline-size}
  .cl-say{margin:0 0 4px}
  .cl-note{margin:0 0 6px}
  .cl-sum{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 16px;font-size:13px;margin:0 0 6px;color:var(--muted)}
  .cl-sum b{color:var(--ink)}
  .cl-scroll{max-height:min(420px,52vh);overflow:auto;border:1px solid var(--line);border-radius:8px}
  table.cl-t{width:100%;border-collapse:collapse;font-size:13px}
  .cl-t th{position:sticky;top:0;background:var(--panel);text-align:left;font-size:12px;font-weight:600;padding:6px 8px;border-bottom:1px solid var(--line)}
  .cl-t th.num{text-align:right}
  .cl-t th{white-space:nowrap}
  .cl-t td{padding:4px 8px;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:break-word;text-align:left}
  .cl-t tr:last-child td{border-bottom:0}
  .cl-t tbody tr{cursor:pointer}
  .cl-t tbody tr:hover{background:var(--accent-soft)}
  .cl-t tr.ignored{opacity:.6}
  .cl-t td.cl-d,.cl-t td.cl-n{white-space:nowrap}
  .cl-t td.cl-n{text-align:right}
  .cl-t td.cl-m,.cl-t td.cl-a,.cl-t td.cl-c{font-size:12px}
  .cl-t td.cl-m{color:var(--muted)}
  .cl-open{background:none;border:0;padding:6px 0;margin:-6px 0;color:inherit;font:inherit;font-weight:600;text-align:left;cursor:pointer}
  .cl-open:hover,.cl-open:focus-visible{text-decoration:underline}
  .cl-md p{margin:0 0 6px}.cl-md ul,.cl-md ol{margin:4px 0 6px;padding-left:20px}.cl-md li{margin:2px 0}.cl-md>:last-child{margin-bottom:0}
  .cl-only{margin:0 0 10px}
  .cl-only .link{min-height:36px}
  @container (max-width:500px){
    .cl-scroll{border:0;max-height:min(440px,50vh)}
    table.cl-t,.cl-t tbody{display:block}
    .cl-t thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
    .cl-t tr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 10px;border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin:0 0 6px;min-height:44px}
    .cl-t td{display:block;border:0;padding:0;background:none !important}
    .cl-t td:empty{display:none}
    .cl-t td.cl-p{grid-column:1;grid-row:1;font-size:14px}
    .cl-t td.cl-n{grid-column:2;grid-row:1;font-size:14px;font-weight:600}
    .cl-t td.cl-d{grid-column:1/-1;color:var(--muted);font-size:12px}
    .cl-t td.cl-m,.cl-t td.cl-a,.cl-t td.cl-c{grid-column:1/-1}
  }`;
  document.head.appendChild(css);
})();
