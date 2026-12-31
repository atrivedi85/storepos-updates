/* Ledger Desk AI chat: exact answers from the books to money questions, and to "undo", "skip", "all X is Y", "why X is Y".
   The AI is not asked. Reading and counting: askbooks-rules.js. Tables: chatlist.js. Loaded by bridge.js last of the chat files,
   so it sees typed words first, also while a question is open (the question stays open). Nothing in the books changes here. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, A = window.LedgerAskBooks, R = window.LedgerChatRules, W = window.LedgerCheckWords;
  if (!L || !SV || !A || !R || !W || !L.viewState.ai || !L.viewState.ai.cl) return;
  const { acts, esc, acc } = L;
  const ST = L.viewState.ai, BK = ST.bk, S = () => L.S, CL = ST.cl, CP = window.LedgerCardPay;
  const canEdit = () => SV.current().role !== 'view';
  const books = () => ({ accounts: S().accounts, txns: S().txns, journals: L.journals ? L.journals() : [], isUncat: L.isUncat,
    isCardPay: t => !!CP && CP.isCardPay(t, acc(t.accountId) || {}), dups: list => ST.h.findDuplicates(list), waiting: () => ST.depositsWaiting && ST.depositsWaiting() });
  const PICKS = {};
  let serial = 0;

  const para = (text, cls) => `<p${cls ? ' class="' + cls + '"' : ''}>${esc(text)}</p>`;
  function show(u, a) {
    const rows = (a.items || []).map(x => `<li><span>${esc(x[0])}${x[2] ? ` <span class="small muted">${esc(x[2])}</span>` : ''}</span><b>${esc(A.money(x[1]))}</b></li>`).join('');
    const buttons = (a.choices || []).map(c => { const k = 'a' + (++serial); PICKS[k] = { u, pick: c.pick, book: S() }; return `<button type="button" class="btn sm" data-act="abPick" data-k="${k}">${esc(c.label)}</button>`; }).join('');
    const lists = (rows ? `<ul class="ab-list">${rows}</ul>` : '') + (buttons ? `<div class="bk-btns">${buttons}</div>` : '');
    const extra = lists + (a.note ? para(a.note, 'small muted') : '');
    const text = [a.say].concat((a.items || []).map(x => x[0] + ': ' + A.money(x[1])), a.note || []).join('\n');
    const has = a.ids && a.ids.length;
    // a sentence and its lines are one answer; a breakdown by category comes first, then the lines
    if (!has || lists) CL.reply(`<div class="ab">${para(a.say, 'ab-say')}${extra}</div>`, text);
    if (has) { CL.setSubject(a.ids); CL.showTable(a.ids, lists ? 'The lines:' : a.say, '', false, lists ? '' : a.note); }
  }
  acts.abPick = b => {
    const p = PICKS[b.dataset.k]; if (!p || p.book !== S()) return;
    const a = A.answer(p.u, books(), L.today(), p.pick); if (!a) return;
    CL.pushUser(b.textContent); show(p.u, a); CL.redraw();
  };

  // ---------------- "undo": say what can be taken back and give its button; never say something was undone ----------------
  function undo() {
    const list = [];
    const c = BK.checkUndo;
    if (c && c.book === S()) list.push(`<button type="button" class="btn sm" data-act="ckUndo" data-id="${esc(c.x.tid)}">Undo the last check</button>`);
    if (ST.yearUndoButtons) { const y = ST.yearUndoButtons(); if (y) list.push(y); }   // income recorded from deposits
    const D = window.LedgerDoBooks;
    if (D && D.hasDone && D.hasDone()) list.push('<button type="button" class="btn sm" data-act="dbDid">See what was done</button>');
    if ((BK.auto || []).some(a => S().txns.some(t => t.id === a.id && t.aiCat && t.categoryId === t.aiCat))) list.push('<button type="button" class="btn sm" data-act="bkShowAuto">See what the AI sorted</button>');
    const history = ST.aiHistoryButton && ST.aiHistoryButton('btn sm'); if (history) list.push(history);   // aihistory.js
    const say = !canEdit() ? 'Nothing was changed: you can only view this company.'
      : list.length ? 'I haven’t undone anything yet. This is what can be undone from here:'
        : 'I haven’t undone anything, and I have nothing here that I can take back. To change a line, press it on Transactions, or tell me where it belongs, like “move all that say Best Buy to Supplies”.';
    CL.reply(para(say) + (canEdit() && list.length ? `<div class="bk-btns">${list.join('')}</div>` : ''), say);
  }

  // -> true when the words are answered here
  function handle(q) {
    const card = BK && BK.cur, s = W.short(q);
    if ((s === 'skip' || s === 'skipall') && !card) { CL.pushUser(q); CL.reply(para('There is no question waiting, so there is nothing to skip.')); CL.redraw(); return true; }
    const u = A.parse(q, R.makeVocab(S().accounts, S().txns), L.today()); if (!u) return false;
    const done = () => { CL.redraw(); return true; };
    if (u.kind === 'undo') {
      if (s === 'undo' && BK.checkUndo && BK.checkUndo.book === S()) return false;   // checkchat.js takes that one back
      CL.pushUser(q); undo(); return done();
    }
    const b = books();
    if (u.kind === 'move') {
      const x = A.about(b, u.name, u.cat);
      if (!x || !x.lines.length || !canEdit() || !ST.propose) return false;
      ST.propose(q, { action: 'cat', target: x.cat }, x.lines.map(t => t.id)); return true;
    }
    if (u.kind === 'why') {
      const p = A.whyParts(b, u.rest); if (!p) return false;
      const x = A.about(b, p.name, p.cat); if (!x) return false;
      const under = x.lines.filter(t => t.categoryId === x.cat.id);
      if (under.length) { CL.why(q, { ids: under.map(t => t.id) }); return true; }
      if (x.lines.length) { CL.pushUser(q); CL.reply(para('None of the ' + p.name.toUpperCase() + ' lines are under ' + x.cat.name + '.')); CL.setSubject(x.lines.map(t => t.id)); CL.showTable(x.lines.map(t => t.id), 'This is where they are:', ''); return done(); }
      // "why is this in travel" with nothing pointed at
      if (ST.subject().length || !/^(?:this|that|it|these|those|them)?$/.test(p.name)) return false;
      const ids = S().txns.filter(t => !t.ignored && !t.matchOf && t.categoryId === x.cat.id).map(t => t.id);
      CL.pushUser(q);
      if (!ids.length) CL.reply(para('There is nothing under ' + x.cat.name + '.'));
      else CL.showTable(ids, 'I don’t know which line you mean. These are under ' + x.cat.name + '; ask with the name, like “why is ' + (S().txns.find(t => t.id === ids[0]) || {}).payee + ' ' + x.cat.name + '”.', '');
      return done();
    }
    if (u.kind === 'not') {
      const x = A.about(b, u.name, u.cat); if (!x || !x.lines.length) return false;
      const name = u.name.toUpperCase(), under = x.lines.filter(t => t.categoryId === x.cat.id);
      // the payee the open question is about: the words are its answer ("that is not travel")
      if (card && card.type === 'group' && x.lines.some(t => card.ids.includes(t.id))) return false;
      CL.pushUser(q);
      const say = under.length ? 'OK. What should ' + name + ' be instead? Tell me like this: all ' + u.name + ' is Supplies.' : name + ' is not under ' + x.cat.name + '.';
      CL.reply(para(say + (card ? ' The question above is still open.' : '')), say);
      if (under.length) { CL.setSubject(under.map(t => t.id)); CL.showTable(under.map(t => t.id), 'Now under ' + x.cat.name + ':', ''); }
      return done();
    }
    const a = A.answer(u, b, L.today()); if (!a) return false;
    CL.pushUser(q); show(u, a); return done();
  }
  const baseAsk = acts.aiAsk, baseEx = acts.aiEx;
  acts.aiAsk = (...args) => { const el = document.querySelector('#askQ'), q = el ? el.value.trim() : ''; if (q && !ST.asking && handle(q)) return; return baseAsk(...args); };
  acts.aiEx = b => { if (!handle(b.textContent.trim())) return baseEx(b); };

  const css = document.createElement('style');
  css.textContent = `
  .ab p{margin:0}.ab p+p{margin-top:6px}
  .ab-say{overflow-wrap:anywhere}
  .ab-list{list-style:none;margin:8px 0 0;padding:0;max-height:240px;overflow:auto}
  .ab-list li{display:flex;justify-content:space-between;gap:12px;padding:3px 0;border-bottom:1px solid var(--line);font-size:13px}
  .ab-list li span{min-width:0;overflow-wrap:anywhere}
  .ab-list b{white-space:nowrap}
  .ab .bk-btns{margin-top:8px}.ab .small{margin-top:6px}`;
  document.head.appendChild(css);
})();
