/* Ledger Desk: "History & backups" page (Dec 25 2026). Who changed what and when, and the automatic copies of these books.
   The server keeps both locked (cloud/src/ledger-history.js); bridge.js unlocks them in this browser with the company's key. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, H = window.LedgerHistoryRules;
  if (!L || !SV || !SV.history || !H) return;
  const { views, acts, afterRender, esc, money, usDate, modal, closeModal, toast, confirmBox } = L, HY = SV.history;
  const $ = s => document.querySelector(s), $$ = c => money(c / 100);
  const st = L.viewState.history = { tab: 'changes', rows: null, more: false, err: '', q: '', who: '', open: new Set(), copies: null, busy: false };
  const isOwner = () => SV.current().role === 'owner', canEdit = () => L.canEdit();
  const pad = n => String(n).padStart(2, '0'), dayOf = at => { const d = new Date(at); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const clock = at => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const dayName = d => { const t = dayOf(Date.now()), y = dayOf(Date.now() - 864e5); return (d === t ? 'Today, ' : d === y ? 'Yesterday, ' : '') + new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); };

  async function load(older) {
    if (st.busy) return; st.busy = true; st.err = '';
    try {
      await SV.flushed();
      const r = await HY.page(older && st.rows && st.rows.length ? st.rows[st.rows.length - 1].id : 0);
      st.rows = older ? st.rows.concat(r.rows) : r.rows; st.more = r.more;
    } catch (e) { st.err = e.message; }
    st.busy = false; if (L.view === 'history') L.render();
  }
  async function loadCopies() {
    if (st.busy) return; st.busy = true; st.err = '';
    try { await SV.flushed(); st.copies = await HY.backups(); } catch (e) { st.err = e.message; }
    st.busy = false; if (L.view === 'history') L.render();
  }

  // the books were saved since the lists were read (another page, another person): read them again
  const fresh = () => { const v = SV.current().saved; if (st.seen !== v && !st.busy) { st.seen = v; st.rows = null; st.copies = null; } };

  // ---------------- changes ----------------
  const FIELD = { date: 'Date', payee: 'Name', memo: 'Memo', amount: 'Amount', account: 'Account', category: 'Category', store: 'Store', off: '', check: 'Check number', photos: 'Photos', name: 'Name', archived: '', lock: 'Locked through' };
  const val = (k, v) => (k === 'amount' ? $$(v) : k === 'date' || k === 'lock' ? (v ? usDate(v) : 'not locked') : v === '' || v == null ? 'none' : String(v));
  function item(x) {
    const kind = { '+': 'Added', '-': 'Deleted', '~': 'Changed' }[x.k];
    if (x.o === 'lock' || x.o === 'rec') return '';
    const f = Object.entries(x.f || {}).map(([k, [a, b]]) => (k === 'off' ? (b ? 'left out of the books' : 'put back in the books') : k === 'archived' ? (b ? 'archived' : 'brought back') : `${FIELD[k] || k}: <s>${esc(val(k, a))}</s> → <b>${esc(val(k, b))}</b>`)).join('<br>');
    return `<tr><td class="hi-k" data-k="${x.k}">${kind}</td><td class="num small">${x.d ? usDate(x.d) : ''}</td><td>${esc(x.p || '')}${x.o === 'txn' && x.k !== '~' ? `<div class="small muted">${esc(x.a)} · ${esc(x.g)}</div>` : ''}${f ? `<div class="small hi-f">${f}</div>` : ''}${x.w ? `<div class="small muted">${x.ai ? '<span class="chip">AI</span> ' : ''}${esc(x.w)}</div>` : x.ai ? '<div class="small muted"><span class="chip">AI</span></div>' : ''}</td><td class="num">${x.o === 'txn' && x.c != null ? $$(x.c) : ''}</td></tr>`;
  }
  const text = r => (r.who + ' ' + (r.list || []).map(e => H.headline(e, usDate).join(' ') + ' ' + (e.i || []).map(x => [x.p, x.a, x.g, x.c != null ? (Math.abs(x.c) / 100).toFixed(2) + ' ' + $$(Math.abs(x.c)) : '', ...Object.values(x.f || {}).flat()].join(' ')).join(' ')).join(' ')).toLowerCase();
  function changes() {
    if (!HY.on()) return '<div class="panel"><p class="muted">The history starts with the first change you save.</p></div>';
    if (!st.rows) { if (!st.err) setTimeout(load, 0); return st.err ? `<div class="notice">Could not read the history: ${esc(st.err)} <button class="link" data-act="hiAgain">Try again</button></div>` : '<div class="empty"><span class="spin"></span>Reading the history…</div>'; }
    const people = [...new Map(st.rows.map(r => [r.user, r.who])).entries()], q = st.q.trim().toLowerCase();
    const list = st.rows.filter(r => (!st.who || r.user === st.who) && (!q || text(r).includes(q)));
    let day = '';
    return `<div class="toolbar"><input type="search" class="grow" id="hiQ" placeholder="Find a name, amount, account or word" value="${esc(st.q)}" aria-label="Search the history">
        ${people.length > 1 ? `<select id="hiWho" aria-label="Person"><option value="">Everyone</option>${people.map(([u, n]) => `<option value="${esc(u)}"${u === st.who ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>` : ''}</div>
      <div class="panel hi-list" style="padding:0">${list.map(r => {
        const d = dayOf(r.at), head = d === day ? '' : `<h3 class="hi-day">${dayName(d)}</h3>`; day = d;
        const lines = r.list ? r.list.flatMap(e => H.headline(e, usDate)) : ['This change can\'t be opened with your key'], items = (r.list || []).flatMap(e => e.i || []), rows = items.map(item).join(''), total = (r.list || []).reduce((a, e) => a + Object.entries(e.n || {}).reduce((s, [k, v]) => s + (/^(lock|company|rec)/.test(k) ? 0 : v), 0), 0), locked = (r.list || []).some(e => e.lk), open = st.open.has(r.id);
        return head + `<div class="hi-row" data-id="${r.id}"><div class="hi-top"><span class="hi-time">${clock(r.at)}</span><div class="hi-what"><b>${esc(r.who)}</b>${lines.map(x => `<div>${esc(x)}</div>`).join('')}${locked ? '<span class="chip hi-lk">🔒 Changed in a locked month</span>' : ''}</div>${rows ? `<button class="btn sm" data-act="hiOpen" aria-expanded="${open}">${open ? 'Hide' : 'Details'}</button>` : ''}</div>
          ${open && rows ? `<div class="table-wrap"><table class="hi-items"><tbody>${rows}</tbody></table></div>${total > items.length ? `<p class="small muted hi-more">and ${total - items.length} more like these</p>` : ''}` : ''}</div>`;
      }).join('') || `<div class="empty">${st.rows.length ? 'Nothing matches.' : 'No changes yet. Every change from now on shows up here.'}</div>`}</div>
      ${st.more ? `<div style="text-align:center;margin-top:12px"><button class="btn" data-act="hiMore"${st.busy ? ' disabled' : ''}>Show older changes</button></div>` : ''}`;
  }

  // ---------------- backups ----------------
  const WHY = { restore: 'Before a copy was put back', hand: 'Made with the button', rekey: 'Before someone\'s access was removed' };
  function copies() {
    if (!canEdit()) return '<div class="panel"><p class="muted">This company was shared with you to look at only, so its backups are not shown.</p></div>';
    if (!HY.on()) return '<div class="panel"><p class="muted">Backups start by themselves with the first change you save.</p></div>';
    if (!st.copies) { if (!st.err) setTimeout(loadCopies, 0); return st.err ? `<div class="notice">Could not read the backups: ${esc(st.err)} <button class="link" data-act="hiAgain">Try again</button></div>` : '<div class="empty"><span class="spin"></span>Reading the backups…</div>'; }
    let day = '';
    return `<div class="panel"><p style="margin:0 0 10px">Ledger Desk keeps copies of these books by itself while you work: <b>every couple of hours for 2 days</b>, then <b>one a day for 5 weeks</b>, then <b>one a month for about a year</b>. They are locked like your books.</p>
        <div class="toolbar" style="margin:0"><button class="btn primary" data-act="bkNow">Make a copy now</button><button class="btn" data-act="backup">Save a backup file on this computer…</button></div></div>
      <div class="panel hi-list" style="padding:0;margin-top:16px">${st.copies.list.map(c => { const d = dayOf(c.at), head = d === day ? '' : `<h3 class="hi-day">${dayName(d)}</h3>`; day = d;
        return head + `<div class="hi-row" data-id="${c.id}"><div class="hi-top"><span class="hi-time">${clock(c.at)}</span><div class="hi-what">${WHY[c.why] || 'Automatic copy'}</div><button class="btn sm" data-act="bkSee">Look inside</button></div></div>`; }).join('') || '<div class="empty">No copies yet. The first one is made with your next change.</div>'}</div>`;
  }
  views.history = () => { fresh(); return `<div class="page-head"><div><h1>History &amp; backups</h1><p class="sub">Who changed what in ${esc(L.S.company)}, and earlier copies you can go back to.</p></div></div>
    <div class="hi-tabs" role="tablist"><button role="tab" data-act="hiTab" data-t="changes" aria-selected="${st.tab === 'changes'}">Changes</button><button role="tab" data-act="hiTab" data-t="copies" aria-selected="${st.tab === 'copies'}">Backups</button></div>
    ${st.tab === 'changes' ? changes() : copies()}`; };
  afterRender.history = () => {
    const q = $('#hiQ'), w = $('#hiWho');
    if (q) q.oninput = () => { st.q = q.value; const at = q.selectionStart; L.render(); const n = $('#hiQ'); n.focus(); n.setSelectionRange(at, at); };
    if (w) w.onchange = () => { st.who = w.value; L.render(); };
  };
  acts.hiTab = b => { st.tab = b.dataset.t; st.q = ''; st.who = ''; st.rows = null; st.copies = null; st.err = ''; L.render(); };
  acts.hiAgain = () => { st.err = ''; st.rows = null; st.copies = null; L.render(); };
  acts.hiMore = () => load(true);
  acts.hiOpen = b => { const id = Number(b.closest('[data-id]').dataset.id); if (st.open.has(id)) st.open.delete(id); else st.open.add(id); L.render(); };
  acts.bkNow = async () => { try { await SV.flushed(); const r = await HY.keep('hand'); st.copies = null; L.render(); toast(r.made ? 'Copy made' : 'There is already a copy of the books as they are now'); } catch (e) { toast('No copy was made: ' + e.message); } };
  acts.bkSee = async b => {
    const id = Number(b.closest('[data-id]').dataset.id), c = st.copies.list.find(x => x.id === id); b.disabled = true; b.textContent = 'Opening…';
    let data; try { data = JSON.parse(await HY.open(st.copies, id)); if (!Array.isArray(data.txns) || !Array.isArray(data.accounts)) throw new Error('it is not a set of books'); }
    catch (e) { toast('That copy could not be opened: ' + e.message); L.render(); return; }
    L.render();
    const when = usDate(dayOf(c.at)) + ' at ' + clock(c.at), d = H.diff(H.snap(data), L.S), since = d ? H.headline(d, usDate) : [];
    modal(`<h2>Copy from ${when}</h2><p>${data.txns.length.toLocaleString('en-US')} transactions, ${data.accounts.length} accounts${data.lock ? ', locked through ' + usDate(data.lock.through) : ''}.</p>
      <p style="margin-bottom:4px"><b>What changed since then</b></p>${since.length ? `<ul style="margin-top:0">${since.map(x => '<li>' + esc(x) + '</li>').join('')}</ul>` : '<p class="muted">Nothing. The books are the same now.</p>'}
      ${isOwner() ? '<p class="small muted">Putting it back replaces the books with this copy. A copy of how they are now is made first, so you can change your mind.</p>' : '<p class="small muted">Only the owner of these books can put a copy back.</p>'}
      <div class="actions"><button class="btn" id="bcNo">Close</button><button class="btn" id="bcFile">Save as a file</button>${isOwner() && since.length ? '<button class="btn primary" id="bcGo">Put this copy back…</button>' : ''}</div>`, card => {
      card.querySelector('#bcNo').onclick = closeModal;
      card.querySelector('#bcFile').onclick = () => L.downloadFile('LedgerDesk-backup-' + String(data.company || 'books').replace(/[\\/:*?"<>|]/g, '').trim() + '-' + dayOf(c.at) + '.json', JSON.stringify(data, null, 1), 'application/json');
      const go = card.querySelector('#bcGo');
      if (go) go.onclick = async () => {
        if (!(await confirmBox('Put back the copy from ' + when + '?', 'Everything done since then is taken out of ' + L.S.company + '. A copy of how the books are now is kept first.', 'Put it back', true))) return;
        try { await SV.flushed(); if (!SV.saveOk()) throw new Error('your last change is not saved yet'); await HY.keep('restore'); } catch (e) { toast('Not put back: ' + e.message); return; }
        if (!L.replaceBooks(data, 'Put back the copy from ' + when)) return;
        await SV.flushed(); st.rows = null; st.copies = null; L.render(); toast('The books are back to ' + when);
      };
    });
  };
})();
