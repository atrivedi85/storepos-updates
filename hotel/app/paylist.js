// Hotel Desk: the Payments screen (owner, Dec 10 2026). Reports > Accounting Reports > "Payments by Type" opens this instead of a printable sheet.
// A normal list like In House: pick the dates and how the guests paid, tick the lines on the left, then CHANGE PAYMENT TYPE or VOID for all
// the ticked ones at once. Click a line to open that guest's folio; Back on the folio shows this list again.
// Data: GET /report?name=paytype (cloud/src/hotel-reports.js payType, its `list`). The changes use the same actions as the folio, one line at a time:
// 'lineEdit' with a new payment code (owner / manager, reason needed) and 'voidLine' (the hotel's void rules, reversal reasons, approvals and PINs apply). VOID replaced REFUND the same day (owner).
// Hotel Desk only records money: money already taken on a card must still be given back on the card terminal.
const PL = { rows: [], sel: new Set(), sort: { col: 'at', dir: 'asc' }, busy: false, gone: 0, key: '', user: '__all' };
// Check in / Check out instead of the payment's date and time (owner, Dec 10): a guest still in the room shows "In House". The payment date is the tip on the line.
const plOut = r => r.status === 'inhouse' ? 'In House' : r.status === 'reserved' ? 'Not arrived yet' : r.status === 'cancelled' ? 'Cancelled' : r.status === 'noshow' ? 'No show' : dshort(r.depart);
const PL_COLS = [['arrive', 'Check in'], ['depart', 'Check out'], ['guest', 'Guest'], ['room', 'Room'], ['conf', 'Conf. #'], ['name', 'Paid with'], ['last4', 'Card ending'], ['what', 'What'], ['amount', 'Amount', 1], ['user', 'Taken by'], ['comment', 'Comment']];
const plPayOpts = () => dynOpts('paytypes');
const plCan = r => r.what === 'Payment' && r.amount > 0;   // lines that can be ticked: a payment that still stands
function payScreen() {
  const pay = (view.opt && view.opt.pay) || '';
  return `<h1 class="pgt-c">Payments</h1>
  <div class="lst-date pl-f"><label>From <input type="date" id="plFrom" value="${esc(view.from)}"></label><label>To <input type="date" id="plTo" value="${esc(view.to)}"></label>
    <label>Paid with <select id="plPay">${plPayOpts().map(o => `<option value="${esc(o[0])}" ${o[0] === pay ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>
    <button class="btn blue" data-act="plShow">SHOW</button><button class="btn" data-act="repBack">BACK TO REPORTS</button></div>
  <div id="plOut"><div class="hint">Loading…</div></div>`;
}
async function payLoad(keepSel) {
  const box = $('#plOut'); if (!box) return; const key = [view.from, view.to, (view.opt || {}).pay || ''].join('|');
  if (keepSel && PL.key === key) payDraw();   // the screen was drawn again (something changed elsewhere): show what we have while the fresh list loads
  try {
    const qs = new URLSearchParams({ name: 'paytype', from: view.from, to: view.to }); if ((view.opt || {}).pay) qs.set('pay', view.opt.pay);
    const R = await api('/report?' + qs.toString()); if (!$('#plOut')) return;
    const all = R.list || []; PL.rows = all.filter(r => r.state === 'live'); PL.gone = all.filter(r => r.state === 'gone').length;
    if (!keepSel || PL.key !== key) { PL.sel = new Set(); PL.user = '__all'; } else PL.sel = new Set(PL.rows.filter(r => PL.sel.has(r.id) && plCan(r)).map(r => r.id)); PL.key = key;
    payDraw();
  } catch (e) { if ($('#plOut')) $('#plOut').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
}
function payDraw() {
  const box = $('#plOut'); if (!box) return; const s = PL.sort, num = s.col === 'amount' || s.col === 'at', sv = (r, k) => k === 'depart' ? (r.status === 'inhouse' ? '9999' : r.depart) : r[k];
  // who posted the payments in view (for the "Taken by" box); the owner's own lines show a blank name, listed as "(the owner)"
  const names = [...new Set(PL.rows.map(r => r.user))].sort((a, b) => (a || '\uffff').localeCompare(b || '\uffff', 'en'));
  if (PL.user !== '__all' && !names.includes(PL.user)) PL.user = '__all';
  const shown = PL.user === '__all' ? PL.rows : PL.rows.filter(r => r.user === PL.user);
  const list = shown.slice().sort((a, b) => { const x = sv(a, s.col), y = sv(b, s.col), c = num ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true }); return (s.dir === 'desc' ? -c : c) || a.id - b.id; });
  const can = list.filter(plCan), allOn = can.length > 0 && can.every(r => PL.sel.has(r.id)), sel = list.filter(r => PL.sel.has(r.id)), tot = list.reduce((n, r) => n + r.amount, 0), selTot = sel.reduce((n, r) => n + r.amount, 0);
  const uName = u => u === '' ? '(the owner)' : u, userBox = names.length > 1 ? `<label class="pl-user">Taken by <select id="plUser"><option value="__all">Everyone</option>${names.map(u => `<option value="${esc(u === '' ? '__me' : u)}" ${u === PL.user ? 'selected' : ''}>${esc(uName(u))}</option>`).join('')}</select></label>` : '';
  const th = ([k, h, n]) => `<th class="sortable${n ? ' num' : ''}" data-act="plSort" data-col="${k}">${h} <span class="sarr${s.col === k ? ' on' : ''}">${s.col === k ? (s.dir === 'desc' ? '▼' : '▲') : '⇅'}</span></th>`;
  const by = {}; for (const r of list) by[r.name] = (by[r.name] || 0) + r.amount; const types = Object.entries(by).sort((a, b) => b[1] - a[1]);
  box.innerHTML = `<div class="lst-bar"><span>Payments: <b>${list.length}</b></span><span>Total collected: <b>${mm(tot)}</b></span>${types.length > 1 ? `<span class="pl-by">${types.map(([n, v]) => esc(n) + ' <b>' + mm(v) + '</b>').join(' · ')}</span>` : ''}<span class="flex"></span>${userBox}</div>
  <div class="lst-bar pl-act ${sel.length ? 'on' : ''}"><span id="plSelTxt">${sel.length ? `Ticked: <b>${sel.length}</b> · <b>${mm(selTot)}</b>` : 'Tick the lines on the left to change or void several at once.'}</span><span class="flex"></span>
    ${boss() ? `<button class="btn sm blue" data-act="plChange" ${sel.length ? '' : 'disabled'}>CHANGE PAYMENT TYPE</button>` : ''}<button class="btn sm blue" data-act="plVoid" ${sel.length ? '' : 'disabled'}>VOID</button>${boss() && payDeleteOn() ? `<button class="btn sm red" data-act="plDelete" ${sel.length ? '' : 'disabled'}>DELETE</button>` : ''}</div>
  ${list.length ? `<div class="wrap"><table class="lst pl"><tr><th class="pl-c"><input type="checkbox" id="plAll" title="Tick all" ${allOn ? 'checked' : ''} ${can.length ? '' : 'disabled'}></th>${PL_COLS.map(th).join('')}</tr>
    ${list.map(r => `<tr class="click${r.what === 'Refund' ? ' pl-ref' : ''}" data-act="plOpen" data-id="${r.res}" title="Paid ${esc(dshort(r.bdate))} ${esc(new Date(r.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))}"><td class="pl-c">${plCan(r) ? `<input type="checkbox" class="plTick" data-line="${r.id}" ${PL.sel.has(r.id) ? 'checked' : ''} aria-label="Tick this payment">` : ''}</td>
      <td>${esc(dshort(r.arrive))}</td><td>${r.status === 'inhouse' ? '<b class="pl-in">In House</b>' : esc(plOut(r))}</td><td><b>${esc(r.guest)}</b></td><td>${esc(r.room)}</td><td>${esc(r.conf)}</td><td>${esc(r.name)}</td><td>${esc(r.last4)}</td><td>${esc(r.what)}</td><td class="num">${mm(r.amount)}</td><td>${esc(r.user)}</td><td>${esc(r.comment)}</td></tr>`).join('')}</table></div>`
    : '<div class="lst-empty">No payments found for these dates and this payment type.</div>'}
  ${PL.gone ? `<p class="hint">${PL.gone} payment${PL.gone === 1 ? '' : 's'} that ${PL.gone === 1 ? 'was' : 'were'} later voided or changed ${PL.gone === 1 ? 'is' : 'are'} not listed. The folio shows them.</p>` : ''}`;
}
const plSelRows = () => PL.rows.filter(r => PL.sel.has(r.id) && plCan(r));
// PROTECTED CODE (owner's rule, Dec 20 2026): the DELETE button and its master switch (payDeleteOn in app.js) must not be changed,
// removed or bypassed without the owner's OK in so many words — see HANDOFF.md "Protected code".
// DELETE (owner, Dec 13 2026): the stay goes for good. The owner asked for it beside VOID: a stay put in by mistake, or money typed in
// that was never taken, is taken out completely: the reservation, every folio line, the card records and the guest's files go, so the guest
// is in no list or report and revenue, tax and payments go down. Nothing is kept and nothing can be put back. It asks for the reason, the
// confirmation number (or the word DELETE when several stays are ticked) and then the person's own PIN. Owner / manager only.
function plDeleteDialog(rows) {
  const stays = [...new Map(rows.map(r => [r.res, r])).values()], one = stays.length === 1, tot = rows.reduce((n, r) => n + r.amount, 0);
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm" id="plDlg" data-kind="del"><div class="mtitle">Delete ${one ? 'this stay' : 'these ' + stays.length + ' stays'} for good</div>
    <p>${stays.map(r => `<b>${esc(r.guest)}</b>${r.room ? ' · room ' + esc(r.room) : ''}${r.conf ? ' · ' + esc(r.conf) : ''}${r.status === 'inhouse' ? ' · <b>still checked in</b>' : ''}`).join('<br>')}</p>
    <p><b>Everything goes:</b> the reservation, the room and other charges, the taxes, and every payment on ${one ? 'this folio' : 'these folios'} (<b>${mm(tot)}</b> in the report). The guest is out of every list and report, and room revenue, tax and payments go down by the amounts that were there.</p>
    <p class="hint"><b>Nothing is kept and this cannot be undone.</b> Hotel Desk only records money: if a card was really charged, the bank still has it &mdash; give it back on the card terminal. A booking that came from a booking site must be cancelled there too. A guest who is still checked in must be checked out first.</p>
    <div class="grid"><label class="c12">Why *<input id="pl_note" maxlength="100" autocomplete="off"></label>
      <label class="c12">Type ${one ? 'the confirmation number (' + esc(stays[0].conf || '') + ')' : 'DELETE'} to confirm *<input id="pl_conf" maxlength="20" autocomplete="off"></label></div>
    <div class="err" id="pl_err"></div><div class="mfoot"><button class="btn" data-act="plCancel">Cancel</button><button class="btn red" data-act="plGo">DELETE ${one ? 'THE STAY' : stays.length + ' STAYS'}</button></div></div></div>`;
  $('#pl_note').focus();
}
// One action for one line, asking for a reason or a PIN only once: what the person answered is kept for the next lines.
async function plOp(name, a, keep) {
  let ok = [];
  for (let i = 0; i < 6; i++) {
    try { return await api('/op', { op: name, a: { ...a, ...keep, ...(ok.length ? { ok } : {}) } }); }
    catch (e) {
      const n = e.data && e.data.need; if (!n || typeof ruAsk !== 'function') throw e;
      const x = await ruAsk(n, e.message); if (!x) { e.cancelled = true; throw e; }
      const { ok: yes, ...rest } = x; if (yes) ok = [...ok, yes]; Object.assign(keep, rest);
    }
  }
  throw new Error('That needs more than the screen can ask. Ask a manager.');
}
function plDialog(kind) {
  const rows = plSelRows(); if (!rows.length) return; const tot = rows.reduce((n, r) => n + r.amount, 0), codes = S.config.codes.filter(k => ['CASH', 'CRED', 'GFTCRD'].includes(k.type) && !['GR', 'PO', 'RW'].includes(k.code));
  const cards = rows.filter(r => r.type === 'CRED').length, skip = rows.filter(r => r.type === 'AREC').length; const folios = new Set(rows.map(r => r.res)).size;
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm" id="plDlg" data-kind="${kind}"><div class="mtitle">${kind === 'void' ? 'Void' : 'Change payment type'}: ${rows.length} payment${rows.length === 1 ? '' : 's'}</div>
    <p><b>${rows.length}</b> ticked payment${rows.length === 1 ? '' : 's'}, <b>${mm(tot)}</b> in all.</p>
    ${kind === 'void' && boss() ? `<p><b>VOID takes off the whole folio</b> of ${folios === 1 ? 'this guest' : 'these ' + folios + ' guests'}: room charges, taxes and every payment (cash and card). The balance becomes 0.00, and room revenue, tax and payments all go down.</p>` : ''}
    ${kind === 'void' ? `<p class="hint">${boss() ? 'Every line stays on the folio, crossed out, with a line that takes it off. ' : "Each one is voided: the payment stays on the folio with a line that takes it off, and the guest's balance goes back up by that amount. "}${cards ? '<b>Hotel Desk only records the void: if a card was really charged, void or refund it on your card terminal too.</b>' : ''}</p>
      <div class="grid"><label class="c12">Why${boss() ? ' *' : ''} (shows on each folio)<input id="pl_note" maxlength="100"></label></div>`
    : `<p class="hint">Use this when payments were entered as the wrong type (Cash instead of Visa). The amounts stay the same; each folio keeps the old line and shows the change.</p>
      <div class="grid"><label class="c12">New payment type<select id="pl_code">${codes.map(k => `<option value="${esc(k.code)}">${esc(k.name)}</option>`).join('')}</select></label><label class="c12">Why *<input id="pl_why" maxlength="100"></label></div>`}
    ${skip ? `<p class="hint">${skip} ticked line${skip === 1 ? '' : 's'} (direct bill) cannot be done from here and will be skipped.</p>` : ''}
    <div class="err" id="pl_err"></div><div class="mfoot"><button class="btn" data-act="plCancel">Cancel</button><button class="btn blue" data-act="plGo">${kind === 'void' ? 'VOID ' + rows.length : 'CHANGE ' + rows.length}</button></div></div></div>`;
  const f = $('#pl_why') || $('#pl_note'); if (f) f.focus();
}
async function plGo() {
  const dlg = $('#plDlg'); if (!dlg || PL.busy) return; const kind = dlg.dataset.kind, rows = plSelRows(), keep = {}, done = [], failed = [], skipped = [];
  let code = '', why = '', note = '';
  if (kind === 'change') { code = $('#pl_code').value; why = $('#pl_why').value.trim(); if (!why) { $('#pl_err').textContent = 'Type why the payment type is changed.'; return $('#pl_why').focus(); } }
  else note = $('#pl_note').value.trim();
  const whole = kind === 'void' && boss();   // owner, Dec 11: VOID always means the whole folio (owner / manager); desk staff can only void a payment
  if (whole && !note) { $('#pl_err').textContent = 'Type why the folio is voided.'; return $('#pl_note').focus(); }
  const many = kind === 'del' && new Set(rows.map(r => r.res)).size > 1, typed = kind === 'del' ? $('#pl_conf').value.trim() : '';
  if (kind === 'del') { if (!note) { $('#pl_err').textContent = 'Type why the stay is deleted.'; return $('#pl_note').focus(); } if (!typed) { $('#pl_err').textContent = 'Type the confirmation number to confirm.'; return $('#pl_conf').focus(); } }
  const seen = new Set(), bad = new Map();
  PL.busy = true; const btn = dlg.querySelector('[data-act=plGo]'); btn.disabled = true;
  try {
    for (const r of rows) {
      btn.textContent = 'Working… ' + (done.length + failed.length + skipped.length + 1) + ' of ' + rows.length;
      try {
        if (kind === 'change') { if (r.type === 'AREC' || r.code === code) { skipped.push(r); continue; } await plOp('lineEdit', { res: r.res, id: r.id, code, reason: why }, keep); }
        else if (kind === 'del') { if (bad.has(r.res)) throw new Error(bad.get(r.res)); if (!seen.has(r.res)) { try { await plOp('deleteStay', { res: r.res, reason: note, confirm: typed, multi: many }, keep); } catch (e) { if (!e.cancelled) bad.set(r.res, e.message); throw e; } seen.add(r.res); } }
        else if (whole) { if (bad.has(r.res)) throw new Error(bad.get(r.res)); if (!seen.has(r.res)) { try { await plOp('voidFolio', { res: r.res, comment: note }, keep); } catch (e) { if (!e.cancelled) bad.set(r.res, e.message); throw e; } seen.add(r.res); } }
        else { if (r.type === 'AREC') { skipped.push(r); continue; } await plOp('voidLine', { line: r.id, comment: note }, keep); }
        done.push(r); PL.sel.delete(r.id);
      } catch (e) { if (e.cancelled) break; failed.push([r, e.message]); if (e.status === 401) break; }
    }
  } finally { PL.busy = false; }
  $('#modal').innerHTML = ''; if (typeof refresh === 'function') refresh();
  const word = kind === 'void' ? 'Voided' : kind === 'del' ? 'Deleted' : 'Changed', left = rows.length - done.length - failed.length - skipped.length;
  if (failed.length || left) {
    $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle">${word} ${done.length} of ${rows.length}</div>${skipped.length ? `<p>${skipped.length} skipped (nothing to do, or not possible from here).</p>` : ''}${left ? `<p>${left} not started (stopped).</p>` : ''}
      ${failed.length ? `<p>These were <b>not</b> done and are still ticked:</p><ul class="pl-fail">${failed.map(([r, m]) => `<li><b>${esc(r.guest)}</b> ${esc(r.room ? 'room ' + r.room : '')} ${mm(r.amount)}: ${esc(m)}</li>`).join('')}</ul>` : ''}<div class="mfoot"><button class="btn blue" data-act="plCancel">OK</button></div></div></div>`;
  } else toast(kind === 'del' ? 'Deleted ' + done.length + ' stay' + (done.length === 1 ? '' : 's') + '.' : word + ' ' + done.length + ' payment' + (done.length === 1 ? '' : 's') + (skipped.length ? ' (' + skipped.length + ' skipped)' : '') + '.');
  await payLoad(true);
}
document.addEventListener('change', e => {
  const t = e.target; if (!t || !$('#plOut')) return;
  if (t.id === 'plUser') { PL.user = t.value === '__all' ? '__all' : t.value === '__me' ? '' : t.value; PL.sel = new Set([...PL.sel].filter(id => { const r = PL.rows.find(x => x.id === id); return r && (PL.user === '__all' ? true : r.user === PL.user); })); return payDraw(); }
  if (t.classList && t.classList.contains('plTick')) { const id = +t.dataset.line; if (t.checked) PL.sel.add(id); else PL.sel.delete(id); return payDraw(); }
  if (t.id === 'plAll') { const sh = PL.user === '__all' ? PL.rows : PL.rows.filter(r => r.user === PL.user); for (const r of sh.filter(plCan)) { if (t.checked) PL.sel.add(r.id); else PL.sel.delete(r.id); } return payDraw(); }
});
document.addEventListener('click', e => {
  if (e.target.closest && e.target.closest('td.pl-c, th.pl-c')) return e.stopPropagation();   // a tick is not a click on the line
  const el = e.target.closest && e.target.closest('[data-act]'); if (!el) return; const a = el.dataset.act;
  if (a === 'plShow') { const f = $('#plFrom').value, t = $('#plTo').value; if (!f || !t || t < f) return toast('Pick a start date and an end date after it.', true); view.from = f; view.to = t; view.opt = { ...(view.opt || {}), pay: $('#plPay').value }; $('#plOut').innerHTML = '<div class="hint">Loading…</div>'; return payLoad(); }
  if (a === 'plSort') { const c = el.dataset.col; PL.sort = { col: c, dir: PL.sort.col === c && PL.sort.dir === 'asc' ? 'desc' : 'asc' }; return payDraw(); }
  if (a === 'plOpen') { view.repFolio = +el.dataset.id; return openFolio(el.dataset.id); }
  if (a === 'plChange') return plDialog('change');
  if (a === 'plVoid') return plDialog('void');
  if (a === 'plDelete') return plDeleteDialog(plSelRows());
  if (a === 'plCancel') { if (!PL.busy) $('#modal').innerHTML = ''; return; }
  if (a === 'plGo') return plGo();
}, true);
