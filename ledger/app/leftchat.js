/* Ledger Desk AI chat: "is everything done?", "what still needs to be done", "is October done?". The answer is counted from the books
   here; the AI never writes it and is not needed. Nothing in the books changes. Reading the question and making the list:
   leftover-rules.js. Loaded by bridge.js after checkchat.js, so it sees typed words first, also while a question is open. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, W = window.LedgerLeftover;
  if (!L || !SV || !W || !L.viewState.ai || !L.viewState.ai.h) return;
  const { C, acts, esc, money, usDate, acc } = L;
  const ST = L.viewState.ai, S = () => L.S, H = () => ST.h;
  const canEdit = () => SV.current().role !== 'view';
  const aiOn = () => !!(ST.status && ST.status.ok && ST.status.hasText) && !(window.LedgerAI && window.LedgerAI.isOff());
  const plural = (n, w) => n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const monthEnd = k => iso(new Date(+k.slice(0, 4), +k.slice(5, 7), 0));
  const monthName = k => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const days = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
  const fmt = { money, date: usDate };

  // ---------------- counting ----------------
  const depAcc = () => L.sysAcc('deposits');
  // what is still sitting in "Bank Deposits (not income)": recording income from it lowers this
  function depositBalance() {
    const d = depAcc(); if (!d) return 0;
    return C.natural(d, C.debits(L.live().concat(L.journals ? L.journals() : []))[d.id]);
  }
  const depositLines = () => { const d = depAcc(); return d ? L.live().filter(t => t.categoryId === d.id && t.amount > 0) : []; };
  // banks and cards whose newest line is well before the day `to`
  function staleAt(to) {
    const newest = new Map();
    L.live().forEach(t => [t.accountId, t.categoryId].forEach(id => { if (id && !(newest.get(id) >= t.date)) newest.set(id, t.date); }));
    return S().accounts.filter(a => !a.archived && !a.sample && !a.sys && (a.detail === 'bank' || a.detail === 'credit'))
      .map(a => ({ id: a.id, name: a.name, last: newest.get(a.id) || '' })).filter(a => a.last && a.last < to && days(a.last, to) > 6);
  }
  // accounts named "... interest not split yet": the loan payments sitting on them
  function unsplitIn(from, to) {
    return S().accounts.filter(a => !a.archived && /interest not split yet/i.test(a.name)).map(a => {
      const ts = L.live().filter(t => t.source !== 'opening' && t.date >= from && t.date <= to &&
        ((t.categoryId === a.id && t.amount < 0) || (t.accountId === a.id && t.amount > 0)));
      return { id: a.id, name: a.name, ids: ts.map(t => t.id), n: ts.length, total: ts.reduce((n, t) => n + Math.abs(t.amount), 0) };
    }).filter(a => a.n);
  }
  function count() {
    const waits = window.LedgerCardPay ? window.LedgerCardPay.waiter(S()) : () => '';
    const checks = [], cardpays = [], other = [];
    H().candidates().forEach(t => (ST.isCheckLine && ST.isCheckLine(t) ? checks : waits(t) ? cardpays : other).push(t.id));
    const open = ST.depositsWaiting && ST.depositsWaiting();   // yearincome.js: null until income was recorded from deposits there
    const bal = open ? open.total : depositBalance(), deps = bal >= 1 ? depositLines().filter(t => !open || open.ids.has(t.id)) : [], dates = deps.map(t => t.date).sort();
    const now = new Date(), since = new Date(); since.setDate(since.getDate() - 90);
    const dups = H().findDuplicates(L.live().filter(t => t.date >= since.toISOString().slice(0, 10)));   // as on the Problems tab
    const unsplit = unsplitIn('', '9999');
    return {
      n: {
        checks: checks.length, cardpays: cardpays.length, other: other.length, dups: dups.length, unsplit,
        deposits: deps.length, depositTotal: bal, depFrom: dates[0], depTo: dates[dates.length - 1], depPart: deps.reduce((n, t) => n + t.amount, 0) - bal >= 1,
        stale: staleAt(iso(new Date(now.getFullYear(), now.getMonth(), 0)))
      },
      ids: { checks, cardpays, other, deposits: deps.map(t => t.id), dups: dups.flatMap(d => [d.other.id, d.t.id]), unsplit: unsplit.flatMap(a => a.ids) }
    };
  }

  // ---------------- the answer ----------------
  // { head, items: [{ now, title, note, button: [label, act, data] }], after, ids }
  function everything() {
    const c = count(), list = W.build(c.n, fmt), co = S().company, lines = L.live();
    if (!lines.length) return { head: 'There is nothing in the books for ' + co + ' yet. Add your bank and card statements to begin.', items: [], ids: [], button: ['Add statements', 'bkFiles'] };
    let stale = 0;
    const items = list.map(x => {
      let button = null;
      if (x.k === 'checks') button = ['Go through the checks', 'ckStart'];
      else if (x.k === 'other' || x.k === 'cardpays') button = aiOn() ? [x.k === 'other' ? 'Sort them' : 'Match them', 'bkStart'] : ['Show them', 'lfShow', c.ids[x.k]];
      else if (x.k === 'stale') button = stale++ ? null : ['Add statements', 'bkFiles'];   // one button does for all of them
      else if (x.k === 'deposits') button = ['Show them', 'lfDeps'];
      else if (x.k === 'dups') button = ['Look at them', 'meProbs'];
      return { now: x.now, title: x.title, note: x.note, button, more: x.k === 'deposits' ? ['Record as income', 'yiStart'] : null };
    });
    const last = lines.reduce((m, t) => (t.date > m ? t.date : m), '');
    const ids = ['other', 'cardpays', 'checks', 'deposits', 'dups'].flatMap(k => c.ids[k]);
    return { head: headline(items, co, 'through ' + usDate(last)), items, ids: ids.length ? ids : c.ids.unsplit };
  }
  function headline(items, co, through) {
    const n = items.filter(x => x.now).length, wait = items.length - n;
    if (n) return `Not yet. ${n === 1 ? '1 thing is' : n + ' things are'} left for ${co}:`;
    if (wait) return `Yes, except ${wait === 1 ? 'one thing that can wait' : wait + ' things that can wait'}. Everything else is done for ${co}, ${through}.`;
    return `Yes, everything is done for ${co}, ${through}.`;
  }
  // one month, from the month-end check
  function oneMonth(k) {
    const r = H().monthCheck(k), name = monthName(k), co = S().company, over = r.to < L.today();
    const inM = t => t.date >= r.from && t.date <= r.to, lines = L.live().filter(inM);
    const stale = over ? staleAt(r.to) : [];
    if (!lines.length && !(stale.length && L.live().some(t => t.date < r.from))) return { head: `There is nothing in the books of ${co} for ${name}.`, items: [], ids: [] };
    const items = [], ids = [], by = {};
    r.items.forEach(x => { if (x.act && !x.ok) by[x.act[1]] = x; });
    const add = (x, button, list, more) => { items.push({ now: true, title: x.title, note: x.detail, button, more }); ids.push(...(list || [])); };
    if (by.meUncat) add(by.meUncat, ['Show them', 'meUncat'], lines.filter(t => L.isUncat(t) && t.source !== 'income').map(t => t.id));
    // the month-end check also lists card payments paid with the owner's own money, and ones already counted above: only those filed wrongly are left
    const wrong = window.LedgerCardPay ? lines.filter(t => { const a = acc(t.accountId), c = acc(t.categoryId); return a && c && !t.transferWith && !t.matchOf && (c.type === 'expense' || c.type === 'income') && window.LedgerCardPay.isCard(a) && window.LedgerCardPay.isCardPay(t, a); }) : [];
    if (wrong.length) add({ title: plural(wrong.length, 'card payment') + ' filed as income or an expense', detail: 'A card payment only moves your own money.' }, ['Show them', 'lfShow', wrong.map(t => t.id)], wrong.map(t => t.id));
    const open = ST.depositsWaiting && ST.depositsWaiting();
    const deps = depositBalance() >= 1 ? depositLines().filter(t => inM(t) && (!open || open.ids.has(t.id))) : [];
    if (deps.length && by.meDeps) add(by.meDeps, ['Show them', 'lfDeps'], deps.map(t => t.id), ['Record as income', 'yiStart']);
    if (by.meProbs) add(by.meProbs, ['Look at them', 'meProbs'], H().findDuplicates(lines).flatMap(d => [d.other.id, d.t.id]));
    stale.forEach((a, i) => items.push({ now: true, title: 'Statements for ' + a.name, note: 'The last transaction is from ' + usDate(a.last) + '.', button: i ? null : ['Add statements', 'bkFiles'] }));
    unsplitIn(r.from, r.to).forEach(a => { items.push({ now: false, title: `Interest to split on ${plural(a.n, 'loan payment')} (${money(a.total)})`, note: 'This can wait for the lender’s yearly interest letter in January.', button: null }); ids.push(...a.ids); });
    const n = items.filter(x => x.now).length, wait = items.length - n;
    const head = n ? `Not yet. ${n === 1 ? '1 thing is' : n + ' things are'} left for ${co} in ${name}:`
      : wait ? `Yes, except ${wait === 1 ? 'one thing that can wait' : wait + ' things that can wait'}. Everything else is done for ${co} in ${name}.`
      : over ? `Yes, everything is done for ${co} in ${name}.` : `Yes, everything in the books for ${name} is done so far.`;
    return { head, items, ids, month: k, after: over ? '' : name + ' isn’t over yet, so more may come.' };
  }

  // ---------------- drawing ----------------
  const SHOW = {};
  let serial = 0;
  function button(b, month) {
    if (!b || !canEdit()) return '';
    const key = 'f' + (++serial); SHOW[key] = { ids: b[2] || [], month: month || '' };
    return `<div><button type="button" class="btn sm" data-act="${b[1]}" data-k="${key}">${esc(b[0])}</button></div>`;
  }
  function html(a) {
    const row = (x, month) => `<li><div class="lf-t">${esc(x.title)}</div>${x.note ? `<div class="small muted">${esc(x.note)}</div>` : ''}${button(x.button, month)}${button(x.more, month)}</li>`;
    const list = now => { const l = a.items.filter(x => x.now === now); return l.length ? `<ol class="lf-list">${l.map(x => row(x, a.month)).join('')}</ol>` : ''; };
    return `<div class="lf"><p class="lf-head">${esc(a.head)}</p>${list(true)}${a.items.some(x => !x.now) ? '<p class="lf-wait">Can wait</p>' + list(false) : ''}${a.after ? `<p class="small muted">${esc(a.after)}</p>` : ''}${button(a.button)}</div>`;
  }
  const words = a => [a.head].concat(a.items.map(x => (x.now ? '- ' : '- Can wait: ') + x.title + (x.note ? '. ' + x.note : '')), a.after || []).join('\n');

  function reply(q, month) {
    const a = month ? oneMonth(month) : everything();
    ST.chat.push({ n: ST.stamp(), role: 'user', text: q });
    ST.chat.push({ n: ST.stamp(), role: 'assistant', text: words(a), html: html(a) });
    const el = document.querySelector('#askQ'); if (el) el.value = ''; ST.draft = '';
    if (a.ids.length && ST.matched) ST.matched(Array.from(new Set(a.ids)));   // "show me those"
    ST.tab = 'chat';
    if (L.view === 'ai') L.render(); else L.go('ai');
    // the new answer in view: its top, when it is taller than the chat
    setTimeout(() => {
      const c = document.querySelector('#chat'); if (!c) return;
      const all = c.querySelectorAll(':scope > .msg'), last = all[all.length - 1], mine = all[all.length - 2];
      c.scrollTop = c.scrollHeight;
      if (last && last.offsetHeight > c.clientHeight - 60) c.scrollTop += (mine || last).getBoundingClientRect().top - c.getBoundingClientRect().top - 4;
    }, 40);
  }
  function handle(q) {
    const u = q && W.asked(q, S().company, L.today()); if (!u) return false;
    reply(q, u.month); return true;
  }
  const baseAsk = acts.aiAsk, baseEx = acts.aiEx;
  acts.aiAsk = (...args) => { const el = document.querySelector('#askQ'); if (handle(el ? el.value.trim() : '')) return; return baseAsk(...args); };
  acts.aiEx = b => { if (!handle(b.textContent.trim())) return baseEx(b); };

  // ---------------- the buttons ----------------
  // the month-end buttons look at the month picked on that tab
  ['meUncat', 'meProbs'].forEach(name => { const base = acts[name]; acts[name] = b => { const k = b && b.dataset && SHOW[b.dataset.k]; if (k && k.month) ST.month = k.month; return base(b); }; });
  acts.lfDeps = b => {
    const d = depAcc(), m = (SHOW[b.dataset.k] || {}).month; if (!d) return;
    Object.assign(L.viewState.register, { acct: d.id, q: '', uncat: false, dir: '', store: 'all', limit: 300, only: null, range: m ? 'custom' : 'all', from: m ? m + '-01' : '', to: m ? monthEnd(m) : '' });
    if (L.viewState.register.sel) L.viewState.register.sel.clear();
    L.go('register');
  };
  acts.lfShow = b => { const k = SHOW[b.dataset.k]; if (k && ST.openOnly) ST.openOnly(k.ids, 'what is left to do'); };
  // "Sort them" while a question is open: that question stays first in line instead of being dropped
  const baseStart = acts.bkStart;
  if (baseStart) acts.bkStart = (...args) => { const BK = ST.bk; if (BK && !BK.busy && BK.cur) { BK.q.unshift(BK.cur); BK.cur = null; } return baseStart(...args); };

  // ---------------- the AI gets the same facts, for questions worded some other way ----------------
  const facts = () => {
    const a = everything();
    return '\nWHAT IS STILL LEFT TO DO (exact, counted from the books; never say anything different about what is done or left):\n' + words(a);
  };
  facts.isLeft = true;
  ST.ctxExtra = [facts].concat((ST.ctxExtra || []).filter(f => !f.isLeft));

  const css = document.createElement('style');
  css.textContent = `
  .lf p{margin:0}
  .lf-head{font-weight:600;overflow-wrap:anywhere}
  .lf-list{margin:8px 0 0;padding-left:22px;display:grid;gap:10px}
  .lf-list li{overflow-wrap:anywhere}
  .lf .btn{margin-top:6px}
  .lf .lf-wait{margin-top:12px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
  .lf > p.small{margin-top:8px}`;
  document.head.appendChild(css);
})();
