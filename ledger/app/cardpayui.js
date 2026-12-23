/* Ledger Desk credit card payments on screen: the one question per card on Transactions, the "Matched …" message with
   Undo, "Paid from <bank>" on the lines, and the card's account window. The rules are in cardpay.js. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, CP = window.LedgerCardPay;
  if (!L || !CP) return;
  const { views, acts, afterRender, esc, money, usDate, toast, acc } = L;
  const S = () => L.S;
  const canEdit = () => !window.ledgerServer || window.ledgerServer.current().role !== 'view';
  const n_ = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  let asked = new Set(), ownerFor = '';   // lines the panel is asking about; the group choosing an owner's money account

  const banks = () => S().accounts.filter(a => CP.isBank(a) && !a.archived);
  const cards = () => S().accounts.filter(a => CP.isCard(a) && !a.archived);
  const drawAcc = () => S().accounts.find(a => a.type === 'equity' && /draw|distribution/i.test(a.name) && !a.archived);

  function groupsHere() {
    if (!canEdit()) return [];
    const id = L.viewState.register.acct, a = id !== 'all' && acc(id);
    return CP.groups(S()).filter(g => !a || g.acct === id);
  }
  const btn = (g, to, label, primary) => `<button type="button" class="btn${primary ? ' primary' : ''}" data-act="cpAnswer" data-key="${esc(g.key)}" data-to="${esc(to)}">${esc(label)}</button>`;
  function question(g) {
    const a = acc(g.acct) || {}, span = usDate(g.dates[0]) + (g.ids.length > 1 ? ' – ' + usDate(g.dates[g.dates.length - 1]) : '');
    const skip = `<button type="button" class="btn" data-act="cpSkip" data-key="${esc(g.key)}">Not sure yet</button>`;
    let head, sub, buttons;
    if (g.kind === 'bank') {
      const owners = CP.ownerAccounts(S()), covered = g.covered.map(id => acc(id).name);
      head = `${n_(g.ids.length, 'payment')} to ${esc(a.name)}, ${money(g.total)} total. Which bank account did you pay from?`;
      sub = `${span}. Paying your card moves your own money: it is not income or an expense. I will remember your answer for this card.` +
        (covered.length ? ` The statement in your books for ${esc(covered.join(' and '))} covers these dates and I did not find ${g.ids.length === 1 ? 'it' : 'all of them'} there.` : '');
      const other = 'A bank account in another company or my own money';
      buttons = banks().map(b => btn(g, b.id, b.name, true)).join('') +
        (owners.length === 1 ? btn(g, owners[0].id, other) : `<button type="button" class="btn" data-act="cpOwner" data-key="${esc(g.key)}" aria-expanded="${ownerFor === g.key}">${other}</button>`) + skip;
      if (ownerFor === g.key && owners.length !== 1) buttons += `<div class="cp-owner"><span>Which account is the money you put in?</span>${owners.map(o => btn(g, o.id, o.name)).join('') || btn(g, 'new', "Make an Owner's Equity account")}</div>`;
    } else {
      const draw = drawAcc();
      head = `${n_(g.ids.length, 'payment')} from ${esc(a.name)} to a credit card, ${money(g.total)} total. Which card was paid?`;
      const t = S().txns.find(x => x.id === g.ids[0]);
      sub = `${esc(t.payee)} · ${span}. It is not an expense: the purchases on the card already are.`;
      buttons = cards().map(c => btn(g, c.id, c.name, true)).join('') + (draw ? btn(g, draw.id, "A personal card (owner's draw)") : '') + skip;
    }
    return `<section class="panel cp-ask" data-cp="${esc(g.kind)}" aria-label="Card payment question"><h2>${head}</h2><p class="small muted">${sub}</p><div class="cp-btns">${buttons}</div></section>`;
  }
  function panel() {
    const msg = canEdit() ? CP.message(S()) : '', groups = groupsHere();
    asked = new Set(groups.flatMap(g => g.ids));
    window.ledgerCardPayAsked = asked;   // the grouped list leaves these to the question above it
    const done = msg ? `<div class="notice cp-done" role="status"><span>${esc(msg)}</span><span class="cp-acts"><button type="button" class="btn" data-act="cpUndo">Undo</button><button type="button" class="btn" data-act="cpSeen">OK</button></span></div>` : '';
    return done + groups.map(question).join('');
  }

  const baseReg = views.register;
  views.register = () => {
    L.cardPay();
    const top = panel(), html = baseReg();
    if (!top) return html;
    const i = html.indexOf(html.indexOf('<div class="ph-list">') >= 0 ? '<input type="search" id="fQ"' : '<div class="toolbar">\n');
    return i >= 0 ? html.slice(0, i) + top + html.slice(i) : top + html;
  };

  // words on the lines: never "Uncategorized Money In" for a card payment, and "Paid from <bank>" once it is known
  const waitText = kind => 'Card payment: which ' + kind + '?';
  function label(select, t, waits) {
    const kind = t && select && waits(t); if (!kind) return;
    const o = select.options[select.selectedIndex]; if (o) o.textContent = waitText(kind);
  }
  function words() {
    const main = document.getElementById('main'), waits = CP.waiter(S()), byId = new Map(S().txns.map(t => [t.id, t]));
    main.querySelectorAll('tr[data-ids] select.cat').forEach(sel => label(sel, byId.get(sel.closest('tr').dataset.ids.split(',')[0]), waits));
    main.querySelectorAll('tr[data-id]').forEach(tr => {
      const t = byId.get(tr.dataset.id); if (!t) return;
      const sel = tr.querySelector('select.cat'); label(sel, t, waits);
      const from = CP.paidFrom(t, S()); if (!from) return;
      const cell = (sel || tr.querySelector('td > span.small') || {}).parentElement;
      if (!cell) return;
      const viewed = L.viewState.register.acct;
      if (!sel && viewed === t.categoryId && CP.isCard(acc(viewed))) cell.querySelector('span.small').textContent = 'Paid from ' + from;
      cell.querySelectorAll('.why').forEach(w => { if (/^Auto/.test(w.textContent)) w.remove(); });
      const why = document.createElement('div'); why.className = 'why cp-why';
      why.textContent = !t.why ? 'Paid from ' + from : t.why.startsWith('Paid ') ? t.why : 'Paid from ' + from + ' · ' + t.why;
      cell.appendChild(why);
    });
    main.querySelectorAll('.ph-txn[data-id]').forEach(row => {
      const t = byId.get(row.dataset.id); if (!t) return;
      const kind = waits(t), from = CP.paidFrom(t, S()), chip = row.querySelector('.ph-chip');
      if (kind) chip.textContent = waitText(kind); else if (from) chip.textContent = 'Paid from ' + from;
      if (kind && asked.has(t.id) && L.viewState.register.uncat) (row.closest('.ph-swipe') || row).remove();
    });
    main.querySelectorAll('.ph-rows h3').forEach(h => { if (!h.nextElementSibling || h.nextElementSibling.tagName === 'H3') h.remove(); });
    if (asked.size) main.querySelectorAll('.ph-rows').forEach(box => { if (!box.children.length) box.remove(); });
  }
  const baseAfter = afterRender.register;
  afterRender.register = () => { if (baseAfter) baseAfter(); words(); };

  // the edit window says the same
  function editWords(t) { if (t) label(document.getElementById('mCat'), t, CP.waiter(S())); }
  const baseEdit = acts.edit, baseModal = L.txnModal;
  acts.edit = b => { const id = b.closest('tr').dataset.id; baseEdit(b); editWords(S().txns.find(t => t.id === id)); };
  L.txnModal = t => { baseModal(t); editWords(t); };

  const redraw = () => { L.save(); L.updateBadge(); L.render(); };
  const groupOf = b => CP.groups(S()).find(g => g.key === b.dataset.key);
  acts.cpAnswer = b => {
    const g = groupOf(b); if (!g || !canEdit()) return;
    let to = b.dataset.to;
    if (to === 'new') { to = L.uid(); S().accounts.push({ id: to, name: "Owner's Equity", type: 'equity', detail: 'other', sys: '' }); }
    ownerFor = '';
    delete S().cardPayLast;   // the message and Undo are about this answer
    const r = CP.answer(S(), g.ids, to);
    redraw();
    if (!r.n) toast('Nothing to change.');
  };
  acts.cpOwner = b => { ownerFor = ownerFor === b.dataset.key ? '' : b.dataset.key; L.render(); };
  acts.cpSkip = b => {
    const g = groupOf(b); if (!g) return;
    const skip = S().cardPaySkip || (S().cardPaySkip = {}); g.ids.forEach(id => { skip[id] = 1; });
    redraw(); toast('Left for later. They stay marked “Card payment”.');
  };
  function undo() {
    const n = CP.undo(S());
    redraw(); toast(n ? 'Undone: ' + n_(n, 'line') + ' put back as ' + (n === 1 ? 'it was' : 'they were') : 'Those lines were changed since, so they were left as they are.');
  }
  acts.cpUndo = () => { if (canEdit()) undo(); };
  acts.cpSeen = () => { delete S().cardPayLast; redraw(); };

  // the card's account window (Chart of Accounts › Rename): how this card is usually paid
  const baseRename = acts.renameAcct;
  acts.renameAcct = b => {
    const a = acc(b.closest('tr').dataset.acct);
    baseRename(b);
    const save = document.getElementById('aSave');
    if (!CP.isCard(a) || !save) return;
    const now = (S().cardPayFrom || {})[a.id] || '';
    const opts = banks().concat(CP.ownerAccounts(S()));
    if (now && acc(now) && !opts.some(o => o.id === now)) opts.push(acc(now));
    const field = document.createElement('label'); field.className = 'field';
    field.innerHTML = `Payments to this card are usually paid from<select id="aPayFrom"><option value="">Not remembered: ask me</option>${opts.map(o => `<option value="${o.id}"${o.id === now ? ' selected' : ''}>${esc(o.type === 'equity' ? 'Another company or my own money (' + o.name + ')' : o.name)}</option>`).join('')}</select><span class="small muted">Used for new payments to this card. Choose “Not remembered” to forget it.</span>`;
    document.querySelector('#modalCard .grid').appendChild(field);
    const sel = field.querySelector('select');
    save.addEventListener('click', () => {
      if (!document.getElementById('modal').hidden || sel.value === now) return;   // the window stayed open (a name problem), or nothing changed
      if (sel.value) (S().cardPayFrom || (S().cardPayFrom = {}))[a.id] = sel.value; else delete S().cardPayFrom[a.id];
      redraw();
    });
  };

  // books just opened and something was done by itself: say so once
  setTimeout(() => { const msg = canEdit() && L.view !== 'register' && CP.message(S()); if (msg && document.getElementById('toast').hidden) toast(msg, 'Undo', undo); }, 2000);
  if (L.view === 'register') L.render();
})();
