/* Ledger Desk: "Reconcile & lock" page (Dec 25 2026). Tick an account against its statement until the difference is $0.00, then lock the month.
   The rules are in reconcile-rules.js; the lock itself works in app.js save() (history-rules.js), so every screen obeys it. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, R = window.LedgerReconcileRules;
  if (!L || !R) return;
  const { views, acts, afterRender, esc, money, usDate, today, uid, acc, modal, closeModal, toast, confirmBox, sortAccs } = L;
  const $ = s => document.querySelector(s), S = () => L.S, $$ = c => money(c / 100);
  const canEdit = () => L.canEdit(), isOwner = () => !SV || SV.current().role === 'owner', myName = () => (SV && SV.me ? SV.me.name || SV.me.username : 'You');
  const owes = a => a.type === 'liability', shown = (a, c) => (owes(a) ? -c : c) || 0;   // a card's balance is shown as what is owed
  const st = L.viewState.reconcile = { work: null, file: '' };   // work = { acct, end, bal, begin, ticked:Set, older, q }
  const pad = n => String(n).padStart(2, '0');
  const lastMonthEnd = () => { const d = new Date(today() + 'T12:00:00'), e = new Date(d.getFullYear(), d.getMonth(), 0); return e.getFullYear() + '-' + pad(e.getMonth() + 1) + '-' + pad(e.getDate()); };
  const nextLock = day => { const e = monthEndAfter(day); return e <= today() ? e : ''; };   // never a day that is still to come
  const monthEndAfter = day => { const [y, m] = day.split('-').map(Number), e = new Date(Date.UTC(y, m + 1, 0)); return e.toISOString().slice(0, 10); };   // the end of the next month
  const parse = v => { const t = String(v || '').replace(/[$,\s]/g, ''), neg = /^\(.*\)$/.test(t) || /^-/.test(t), n = t.replace(/[()\-]/g, ''); return /^\d*(\.\d{0,2})?$/.test(n) && /\d/.test(n) ? Math.round(Number(n) * 100) * (neg ? -1 : 1) : NaN; };
  const accounts = () => sortAccs(L.registers().filter(a => !a.sample && (a.detail === 'bank' || a.detail === 'credit' || a.detail === 'loan' || a.ofxId)));

  // ---------------- the page ----------------
  function main() {
    const list = accounts(), lock = S().lock, lines = new Map(list.map(a => [a.id, R.lines(S(), a.id)]));
    const row = a => {
      const all = lines.get(a.id), c = R.check(S(), a.id, all), bal = shown(a, R.sum(all.filter(x => x.date <= today())));
      const bad = c && (c.off || c.changed.length);
      return `<tr data-acct="${esc(a.id)}"><td><b>${esc(a.name)}</b>${bad ? `<div class="small neg">⚠ ${c.off ? 'The reconciled lines are now ' + $$(Math.abs(c.off)) + ' different' : c.changed.length + ' reconciled line' + (c.changed.length === 1 ? ' was' : 's were') + ' changed'}. <button class="link" data-act="recWhy">See why</button></div>` : ''}</td>
        <td>${c ? `<span class="rec-ok">✓ through ${usDate(c.last.end)}</span>` : '<span class="muted">Not yet</span>'}</td>
        <td class="num">${$$(bal)}${owes(a) ? ' <span class="small muted">owed</span>' : ''}</td>
        <td style="text-align:right;white-space:nowrap">${c ? '<button class="btn sm" data-act="recPast">Past statements</button> ' : ''}${canEdit() && all.length ? `<button class="btn sm primary" data-act="recStart">${S().recDraft && S().recDraft[a.id] ? 'Continue' : 'Reconcile'}</button>` : ''}</td></tr>`;
    };
    return `<div class="page-head"><div><h1>Reconcile &amp; lock</h1><p class="sub">Check each account against its statement. When the difference is $0.00, the books match the bank. Then lock the month so it can't change by mistake.</p></div></div>
      ${canEdit() ? '' : '<div class="notice">This company was shared with you to look at only.</div>'}
      <div class="panel" style="padding:0"><div class="table-wrap"><table class="rec-accts"><thead><tr><th>Account</th><th>Reconciled</th><th class="num">Balance today</th><th></th></tr></thead><tbody>
      ${list.map(row).join('') || '<tr><td colspan="4" class="empty">Add or import a bank or card account first.</td></tr>'}</tbody></table></div></div>
      <div class="panel rec-lock${lock ? ' on' : ''}" style="margin-top:16px"><h2>${lock ? '🔒 Locked through ' + usDate(lock.through) : '🔓 No month is locked'}</h2>
        <p class="muted small" style="margin-top:0">${lock ? `Locked by ${esc(lock.by || '')} on ${usDate(new Date(lock.at).toISOString().slice(0, 10))}. Amounts, dates, accounts and categories up to that day can't change by mistake. Names, memos and photos still can.` : 'Lock the books through a date, usually after your accounts are reconciled or your taxes are filed. Amounts, dates, accounts and categories up to that day then can\'t change by mistake.'}</p>
        ${canEdit() ? `<div class="toolbar" style="margin-bottom:0"><label class="small" for="lkDate">${lock ? 'Move the lock to' : 'Lock through'}</label><input type="date" id="lkDate" value="${lock ? nextLock(lock.through) : lastMonthEnd()}" max="${today()}"><button class="btn primary" data-act="lockGo">🔒 Lock</button>${lock && isOwner() ? '<button class="btn" data-act="lockOff">Unlock…</button>' : ''}</div>${lock && !isOwner() ? '<p class="small muted" style="margin-bottom:0">Only the owner of these books can unlock them.</p>' : ''}` : ''}</div>`;
  }

  // ---------------- one statement ----------------
  function work() {
    const w = st.work, a = acc(w.acct), sh = R.sheet(S(), w.acct, w.end), all = sh.older.concat(sh.now, sh.later);
    w.ticked = new Set(all.filter(x => w.ticked.has(x.id)).map(x => x.id));       // a line deleted meanwhile is gone
    all.forEach(x => { if (!w.seen.has(x.id)) { w.seen.add(x.id); if (x.date <= w.end && R.tickedAtFirst(x)) w.ticked.add(x.id); } });
    const on = all.filter(x => w.ticked.has(x.id)), have = sh.begin + R.sum(on), diff = w.bal - have, sign = owes(a) ? -1 : 1;
    const big = sh.first && sh.older.length > 0;
    const q = w.q.trim().toLowerCase(), match = x => !q || (x.name + ' ' + x.memo + ' ' + x.check).toLowerCase().includes(q) || money(Math.abs(x.cents) / 100).includes(q) || (Math.abs(x.cents) / 100).toFixed(2).includes(q);
    const row = x => `<tr data-id="${esc(x.id)}" class="${w.ticked.has(x.id) ? 'on' : ''}"><td><input type="checkbox" class="check" data-tick${w.ticked.has(x.id) ? ' checked' : ''} aria-label="On the statement: ${esc(x.name)} ${$$(Math.abs(x.cents))}"></td><td class="num small">${usDate(x.date)}</td>
      <td>${x.journal ? esc(x.name) : `<button class="link payee" style="color:inherit;text-decoration:none;text-align:left" data-act="recEdit">${esc(x.name)}</button>`}${x.check ? ' <span class="chip">Check ' + esc(x.check) + '</span>' : ''}${x.bank ? '' : ' <span class="chip" title="Not from this account\'s own bank file, so it is not ticked for you">typed in</span>'}</td>
      <td class="num">${x.cents < 0 ? $$(-x.cents) : ''}</td><td class="num pos">${x.cents >= 0 ? $$(x.cents) : ''}</td><td class="num rec-one${x.cents >= 0 ? ' pos' : ''}">${x.cents >= 0 ? '+' : ''}${$$(x.cents)}</td></tr>`;
    const group = (title, list, note) => list.length ? `<tr class="rec-group"><td colspan="6">${title}${note ? ` <span class="muted">${note}</span>` : ''}</td></tr>${list.filter(match).map(row).join('')}` : '';
    const olderOff = sh.first && w.begin != null ? w.begin - R.sum(sh.older.filter(x => w.ticked.has(x.id))) : 0;
    const say = { tick: x => `<button class="link" data-hint="${esc(x.id)}">${esc(x.name)}, ${usDate(x.date)}, ${$$(Math.abs(x.cents))}</button> is exactly the difference and is not ticked. Is it on the statement?`,
      untick: x => `<button class="link" data-hint="${esc(x.id)}">${esc(x.name)}, ${usDate(x.date)}, ${$$(Math.abs(x.cents))}</button> is exactly the difference and is ticked. Is it really on the statement?`,
      sign: x => `<b>${esc(x.name)}</b>, ${usDate(x.date)}, ${$$(Math.abs(x.cents))} is half the difference. It may be money ${x.cents < 0 ? 'in' : 'out'} that was entered as money ${x.cents < 0 ? 'out' : 'in'}.`,
      double: x => `<b>${esc(x.name)}</b>, ${usDate(x.date)}, ${$$(Math.abs(x.cents))} is in the books twice.`,
      swap: () => 'Two digits may be switched in one amount (like 54 for 45).' };
    const tips = R.hints(sh, w.ticked, diff).map(h => '<li>' + say[h.k](h.x) + '</li>');
    if (olderOff && diff) tips.unshift(`<li>The books were already ${$$(Math.abs(olderOff))} off <b>before ${usDate(sh.start)}</b>. Check this account's starting balance and the older lines first.</li>`);
    return `<div class="page-head"><div><h1>Reconcile ${esc(a.name)}</h1><p class="sub">Statement through ${usDate(w.end)}. Tick each line that is on the statement. Lines from the bank's own file are ticked for you.</p></div>
        <button class="btn" data-act="recLater">Save for later</button></div>
      <div class="rec-bar" data-ok="${diff ? '' : 1}">
        <div><span>Started at</span><b>${$$(sign * sh.begin)}</b></div><div><span>Ticked: money in</span><b>${$$(R.sum(on.filter(x => x.cents > 0)))}</b></div><div><span>Ticked: money out</span><b>${$$(Math.abs(R.sum(on.filter(x => x.cents < 0))))}</b></div>
        <div><span>Books say</span><b>${$$(sign * have)}</b></div><div><span>Statement says</span><b>${$$(sign * w.bal)}</b> <button class="link small" data-act="recChange">Change</button></div>
        <div class="rec-diff"><span>Difference</span><b>${diff ? $$(Math.abs(diff)) : '✓ $0.00'}</b></div>
        <button class="btn primary" data-act="recFinish"${diff ? ' disabled' : ''}>Finish</button></div>
      ${tips.length ? `<div class="notice rec-tips"><b>What to look at</b><ul>${tips.join('')}</ul></div>` : ''}
      <div class="toolbar"><input type="search" class="grow" id="recQ" placeholder="Find a name or amount" value="${esc(w.q)}" aria-label="Find a name or amount"><button class="btn sm" data-act="recAll">Tick all</button><button class="btn sm" data-act="recNone">Untick all</button><button class="btn sm" data-act="recAdd">Add a missing line…</button></div>
      <div class="panel" style="padding:0"><div class="table-wrap"><table class="rec-lines"><thead><tr><th style="width:28px"></th><th>Date</th><th>Name</th><th class="num">${owes(a) ? 'Charges' : 'Money out'}</th><th class="num">${owes(a) ? 'Payments and credits' : 'Money in'}</th><th class="num rec-one">Amount</th></tr></thead><tbody>
        ${big && !w.older && !q ? `<tr class="rec-group"><td colspan="6"><b>${sh.older.length} older line${sh.older.length === 1 ? '' : 's'}</b> before ${usDate(sh.start)}: ${sh.older.filter(x => w.ticked.has(x.id)).length} counted as already on earlier statements. <button class="link" data-act="recOlder">Show them</button></td></tr>` : group(sh.first ? 'Before ' + usDate(sh.start) : 'Not on an earlier statement', sh.older)}
        ${group('On this statement\'s dates', sh.now)}${group('Just after the statement', sh.later, 'usually left unticked')}
        ${all.length ? '' : '<tr><td colspan="6" class="empty">No open lines up to this date.</td></tr>'}</tbody></table></div></div>`;
  }
  views.reconcile = () => { if (st.work && (st.file !== S() && !acc(st.work.acct))) st.work = null; return st.work && acc(st.work.acct) ? work() : main(); };
  afterRender.reconcile = () => {
    const table = $('.rec-lines'); if (!table) return;
    const w = st.work, redraw = keep => { const y = $('#main').scrollTop; L.render(); $('#main').scrollTop = y; if (keep) { const el = $(`[data-id="${CSS.escape(keep)}"] [data-tick]`); if (el) el.focus({ preventScroll: true }); } };
    table.addEventListener('change', e => { if (!e.target.matches('[data-tick]')) return; const id = e.target.closest('tr').dataset.id; if (e.target.checked) w.ticked.add(id); else w.ticked.delete(id); redraw(id); });
    document.querySelectorAll('[data-hint]').forEach(b => { b.onclick = () => { const id = b.dataset.hint; if (w.ticked.has(id)) w.ticked.delete(id); else w.ticked.add(id); redraw(id); }; });
    const q = $('#recQ'); q.oninput = () => { w.q = q.value; const at = q.selectionStart; redraw(); const n = $('#recQ'); n.focus(); n.setSelectionRange(at, at); };
  };

  function start(a, old) {
    const l = R.last(S(), a.id), d = old || (S().recDraft || {})[a.id];
    const end0 = d ? d.end : l ? monthEndAfter(l.end) : lastMonthEnd(), first = !l;
    const show = c => (c == null ? '' : (shown(a, c) / 100).toFixed(2));
    modal(`<h2>${esc(a.name)}</h2><p class="muted" style="margin-top:0">Type these from the statement.</p><form id="rsF"><div class="grid" style="gap:12px">
      <label class="field">Statement's last day<input type="date" id="rsEnd" value="${end0 > today() ? today() : end0}" required></label>
      <label class="field">${owes(a) ? 'New balance (what you owe)' : 'Ending balance'}<input type="text" inputmode="decimal" id="rsBal" placeholder="0.00" value="${show(d && d.bal)}" required></label>
      ${first ? `<label class="field">${owes(a) ? 'Previous balance' : 'Beginning balance'} <span class="muted small">(optional, helps find old mistakes)</span><input type="text" inputmode="decimal" id="rsBeg" placeholder="0.00" value="${show(d && d.begin)}"></label>` : `<p class="small muted" style="margin:0">Starts from ${$$(shown(a, l.bal))}, reconciled through ${usDate(l.end)}.</p>`}
      </div><p class="small neg" id="rsErr" role="alert"></p><div class="actions"><button type="button" class="btn" id="rsNo">Cancel</button><button class="btn primary">${old ? 'Save' : 'Start'}</button></div></form>`, card => {
      card.querySelector('#rsNo').onclick = closeModal;
      card.querySelector('#rsF').onsubmit = e => {
        e.preventDefault();
        const end = card.querySelector('#rsEnd').value, bal = parse(card.querySelector('#rsBal').value), bg = card.querySelector('#rsBeg'), er = m => { card.querySelector('#rsErr').textContent = m; };
        if (!/^\d{4}-\d\d-\d\d$/.test(end) || end > today()) return er('Choose the last day on the statement.');
        if (l && end <= l.end) return er('This account is already reconciled through ' + usDate(l.end) + '. Choose a later day, or undo that statement first.');
        if (isNaN(bal)) return er('Type the balance like 1234.56');
        const beg = bg && bg.value.trim() ? parse(bg.value) : null; if (beg !== null && isNaN(beg)) return er('Type the beginning balance like 1234.56, or leave it empty.');
        const turn = c => (c == null ? null : (owes(a) ? -c : c) || 0);
        const again = old || d, keep = again && again.end === end;
        st.work = { acct: a.id, end, bal: turn(bal), begin: turn(beg), ticked: new Set(keep ? again.ticked : []), seen: new Set(keep ? again.seen : []), older: false, q: '' }; st.file = S();
        closeModal(); if (L.view !== 'reconcile') L.go('reconcile'); else L.render(); $('#main').scrollTop = 0;
      };
      card.querySelector('#rsBal').focus();
    });
  }
  const rowAcc = b => acc(b.closest('[data-acct]').dataset.acct);
  acts.recStart = b => { const a = rowAcc(b), d = (S().recDraft || {})[a.id]; if (d) { st.work = { acct: a.id, end: d.end, bal: d.bal, begin: d.begin, ticked: new Set(d.ticked), seen: new Set(d.seen), older: false, q: '' }; st.file = S(); L.render(); $('#main').scrollTop = 0; } else start(a); };
  acts.recChange = () => { const w = st.work; start(acc(w.acct), { end: w.end, bal: w.bal, begin: w.begin, ticked: [...w.ticked], seen: [...w.seen] }); };
  acts.recOlder = () => { st.work.older = true; L.render(); };
  const tickAll = on => { const w = st.work, sh = R.sheet(S(), w.acct, w.end); (on ? sh.older.concat(sh.now) : sh.older.concat(sh.now, sh.later)).forEach(x => { if (on) w.ticked.add(x.id); else if (!sh.first || x.date >= sh.start || w.older) w.ticked.delete(x.id); }); L.render(); };
  acts.recAll = () => tickAll(true); acts.recNone = () => tickAll(false);
  acts.recAdd = () => L.txnModal(null);
  acts.recEdit = b => { const t = S().txns.find(x => x.id === b.closest('tr').dataset.id); if (t) L.txnModal(t); };
  const dropDraft = id => { if (S().recDraft) { delete S().recDraft[id]; if (!Object.keys(S().recDraft).length) delete S().recDraft; } };
  acts.recLater = () => {
    const w = st.work; S().recDraft = Object.assign({}, S().recDraft, { [w.acct]: { end: w.end, bal: w.bal, begin: w.begin, ticked: [...w.ticked], seen: [...w.seen] } });
    st.work = null; L.save(); L.render(); toast('Saved. Press Continue to go on with it.');
  };
  acts.recFinish = () => {
    const w = st.work, a = acc(w.acct), r = R.finish(S(), { id: w.acct, end: w.end, bal: w.bal, ticked: w.ticked, recId: uid(), by: myName(), at: Date.now() });
    if (!r) { L.render(); toast('It does not come to $0.00 yet.'); return; }
    dropDraft(w.acct); st.work = null; if (!L.save()) return; L.render();
    const left = accounts().filter(x => { const l = R.last(S(), x.id); return !(l && l.end >= r.end) && R.lines(S(), x.id).some(y => y.date <= r.end); });
    modal(`<h2>✓ ${esc(a.name)} matches the statement</h2><p>${r.n} line${r.n === 1 ? '' : 's'} checked through ${usDate(r.end)}. Balance ${$$(shown(a, r.bal))}${owes(a) ? ' owed' : ''}.</p><p class="muted small">${left.length ? 'Still to reconcile for that date: ' + left.slice(0, 5).map(x => esc(x.name)).join(', ') + (left.length > 5 ? ' and ' + (left.length - 5) + ' more' : '') + '.' : 'Every account is reconciled through that date. You can lock the month now.'}</p>
      <div class="actions"><button class="btn primary" id="rdOk">OK</button></div>`, card => { card.querySelector('#rdOk').onclick = closeModal; });
  };

  // ---------------- finished statements ----------------
  acts.recPast = b => pastBox(rowAcc(b));
  function pastBox(a) {
    const list = R.past(S(), a.id).reverse();
    modal(`<h2>${esc(a.name)}: past statements</h2><div class="table-wrap"><table><thead><tr><th>Through</th><th class="num">Balance</th><th class="num">Lines</th><th>Checked by</th><th></th></tr></thead><tbody>
      ${list.map((r, i) => `<tr><td>${usDate(r.end)}</td><td class="num">${$$(shown(a, r.bal))}</td><td class="num">${r.n}</td><td class="small">${esc(r.by || '')}</td><td style="text-align:right;white-space:nowrap"><button class="btn sm" data-see="${esc(r.id)}">See lines</button>${!i && canEdit() ? ` <button class="btn sm danger" data-undo="${esc(r.id)}">Undo</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <p class="small muted">Only the newest one can be undone. Undo takes the ✓ off its lines and changes no amounts.</p><div class="actions"><button class="btn" id="pbNo">Close</button></div>`, card => {
      card.querySelector('#pbNo').onclick = closeModal;
      card.querySelectorAll('[data-see]').forEach(x => { x.onclick = () => seeLines(a, list.find(r => r.id === x.dataset.see)); });
      card.querySelectorAll('[data-undo]').forEach(x => { x.onclick = async () => { const r = list[0]; if (!(await confirmBox('Undo this statement?', a.name + ' through ' + usDate(r.end) + ' will need to be reconciled again. No amounts change.', 'Undo it', true))) return; if (R.undo(S(), r.id) && L.save()) { L.render(); toast('Undone'); } }; });
    });
  }
  function seeLines(a, r) {
    const list = R.lines(S(), a.id).filter(x => x.rec === r.id);
    modal(`<h2>${esc(a.name)} through ${usDate(r.end)}</h2><p class="small muted">Started at ${$$(shown(a, r.begin))}, in ${$$(r.in)}, out ${$$(Math.abs(r.out))}, ended at ${$$(shown(a, r.bal))}.</p>
      <div class="table-wrap" style="max-height:50vh;overflow:auto"><table><tbody>${list.map(x => `<tr><td class="num small">${usDate(x.date)}</td><td>${esc(x.name)}</td><td class="num">${$$(x.cents)}</td></tr>`).join('')}</tbody></table></div>
      ${list.length !== r.n ? `<p class="small neg">${r.n - list.length} line${r.n - list.length === 1 ? ' is' : 's are'} no longer in the books.</p>` : ''}<div class="actions"><button class="btn" id="slNo">Back</button></div>`, card => { card.querySelector('#slNo').onclick = () => pastBox(a); });
  }
  acts.recWhy = b => {
    const a = rowAcc(b), c = R.check(S(), a.id);
    const kept = c.changed.reduce((s, x) => s + x.cents - x.was, 0), gone = c.off - kept;
    modal(`<h2>${esc(a.name)} changed after it was reconciled</h2><ul>${c.changed.map(x => `<li><b>${esc(x.name)}</b>, ${usDate(x.date)}: was ${$$(x.was)}, now ${$$(x.cents)}</li>`).join('')}${gone ? `<li>Reconciled lines adding up to ${$$(-gone)} were deleted, left out or moved to another account.</li>` : ''}</ul>
      <p class="small muted">History &amp; backups shows who changed what and when. Put the line back as it was, or undo the statement and reconcile it again.</p><div class="actions"><button class="btn" id="rwH">Open the history</button><button class="btn primary" id="rwNo">Close</button></div>`, card => { card.querySelector('#rwNo').onclick = closeModal; card.querySelector('#rwH').onclick = () => { closeModal(); L.go('history'); }; });
  };

  // ---------------- the lock ----------------
  acts.lockGo = () => {
    const to = $('#lkDate').value, lock = S().lock;
    if (!/^\d{4}-\d\d-\d\d$/.test(to) || to > today()) { toast('Choose a day that is not in the future.'); return; }
    if (lock && to === lock.through) { toast('It is locked through that day already.'); return; }
    if (lock && to < lock.through && !isOwner()) { toast('Only the owner of these books can move the lock back.'); return; }
    const from = lock && to > lock.through ? lock.through : '', open = L.live().filter(t => t.date <= to && t.date > from && L.isUncat(t) && t.source !== 'income').length;
    const items = accounts().map(a => ({ a, l: R.last(S(), a.id), any: R.lines(S(), a.id).some(x => x.date <= to && x.date > from) })).filter(x => x.any).map(x => ({ ok: !!x.l && x.l.end >= to, t: esc(x.a.name) + (x.l && x.l.end >= to ? ' is reconciled' : x.l ? ' is reconciled only through ' + usDate(x.l.end) : ' was never reconciled') }));
    items.push({ ok: !open, t: open ? open + ' transaction' + (open === 1 ? ' still needs' : 's still need') + ' a category' : 'Everything has a category' });
    const ready = items.every(x => x.ok);
    modal(`<h2>Lock the books through ${usDate(to)}?</h2><ul class="lk-check">${items.map(x => `<li class="${x.ok ? 'ok' : 'no'}">${x.ok ? '✓' : '!'} ${x.t}</li>`).join('')}</ul><p class="small muted">${ready ? 'All set.' : 'You can lock now and finish these later. A line in a locked month needs the owner\'s OK to change.'}</p>
      <div class="actions"><button class="btn" id="lgNo">Cancel</button><button class="btn primary" id="lgGo">${ready ? 'Lock' : 'Lock anyway'}</button></div>`, card => {
      card.querySelector('#lgNo').onclick = closeModal;
      card.querySelector('#lgGo').onclick = () => { S().lock = { through: to, at: Date.now(), by: myName() }; closeModal(); if (L.save()) { L.render(); toast('Locked through ' + usDate(to)); } };
    });
  };
  acts.lockOff = async () => {
    if (!isOwner() || !(await confirmBox('Unlock the books?', 'Everything through ' + usDate(S().lock.through) + ' can be changed again until you lock it. The history keeps a note of this.', 'Unlock', true))) return;
    delete S().lock; if (L.save()) { L.render(); toast('Unlocked'); }
  };
})();
