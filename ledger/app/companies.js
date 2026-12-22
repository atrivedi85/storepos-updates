/* Ledger Desk: change company from the top of any screen.
   One tap on the company name opens the list, a second tap switches. The drop-down in the side menu keeps working too.
   This only uses what the page already knows (the company names); no other company's books are opened. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp;
  if (!L || !L.companies) return;
  const CO = L.companies, { esc, toast } = L;
  const KEEP = 'ld-view';   // the screen to come back to after the page reloads with the other company
  const KEEP_VIEWS = ['accounts', 'dashboard', 'register', 'reports', 'import', 'scan', 'purchaseBills'];

  // What is known about another company without opening its books: when it was last saved, and when this device last had it open
  const seenKey = file => 'ld-seen:' + file;
  try { localStorage.setItem(seenKey(CO.current()), Date.now()); } catch (e) { /* just not shown */ }
  function when(ms) {
    const day = x => new Date(x).setHours(0, 0, 0, 0), gap = Math.round((day(Date.now()) - day(ms)) / 864e5);
    return gap <= 0 ? 'today' : gap === 1 ? 'yesterday' : new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }
  function about(c) {
    let seen = 0; try { seen = Number(localStorage.getItem(seenKey(c.file))) || 0; } catch (e) { /* none */ }
    const parts = [c.file === CO.current() ? 'Open now' : seen ? 'Opened here ' + when(seen) : 'Not opened on this device yet'];
    if (c.saved) parts.push('last saved ' + when(c.saved));
    if (c.role === 'view') parts.push('view only');
    else if (c.shared && (!c.role || c.role === 'owner')) parts.push('shared with ' + c.shared);
    return parts.join(' · ');
  }
  const nameOf = c => c.file === CO.current() && (!c.role || c.role === 'owner') ? L.S.company : c.name;
  const list = () => {
    const all = CO.list().slice();
    if (!all.some(c => c.file === CO.current())) all.unshift({ file: CO.current(), name: L.S.company, role: 'owner' });
    return all;
  };

  const top = document.querySelector('.workspace-top');
  const btn = document.createElement('button');
  btn.type = 'button'; btn.id = 'coSwitch'; btn.className = 'co-switch';
  btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-controls', 'coSheet');
  btn.innerHTML = '<span class="co-switch-text"><small>Company</small><b id="coName"></b></span><span class="co-switch-caret" aria-hidden="true"></span>';
  btn.querySelector('#coName').textContent = L.S.company || 'My Company';
  top.insertBefore(btn, top.firstChild);

  const sheet = document.createElement('dialog');
  sheet.id = 'coSheet'; sheet.setAttribute('aria-labelledby', 'coSheetTitle');
  document.body.appendChild(sheet);

  function rows(query) {
    const q = String(query || '').trim().toLowerCase();
    const found = list().filter(c => !q || nameOf(c).toLowerCase().includes(q));
    return found.map(c => {
      const on = c.file === CO.current();
      return `<button type="button" class="co-row${on ? ' on' : ''}" data-co="${esc(c.file)}"${on ? ' aria-current="true"' : ''}><span>${esc(nameOf(c))}<small class="co-about">${esc(about(c))}</small></span><i aria-hidden="true">${on ? '✓' : ''}</i></button>`;
    }).join('') || '<p class="muted co-none">No company matches.</p>';
  }
  function open() {
    const many = list().length > 6;
    sheet.innerHTML = `<div class="co-sheet-head"><h2 id="coSheetTitle">Your companies</h2><button type="button" class="btn" id="coClose">Close</button></div>
      ${many ? '<input type="search" id="coFind" placeholder="Search companies" autocomplete="off" aria-label="Search companies">' : ''}
      <div id="coRows">${rows('')}</div>
      <button type="button" class="co-row co-add" id="coAdd"><span>+ Add a company</span></button>`;
    sheet.querySelector('#coClose').onclick = () => sheet.close();
    sheet.querySelector('#coAdd').onclick = () => { sheet.close(); CO.add(); };
    const find = sheet.querySelector('#coFind');
    if (find) find.oninput = () => { sheet.querySelector('#coRows').innerHTML = rows(find.value); };
    sheet.showModal();
    const current = sheet.querySelector('.co-row.on') || sheet.querySelector('.co-row');
    if (current) current.focus();
  }
  async function pick(file) {
    sheet.close();
    if (file === CO.current()) return;
    if (window.ledgerScanUnsaved && window.ledgerScanUnsaved() && !(await L.confirmBox('Leave this scan?', 'The bill or receipt on the screen is not saved yet.', 'Change company', true))) return;
    try { sessionStorage.setItem(KEEP, L.view); } catch (e) { /* the new company just opens on its first screen */ }
    CO.switchTo(file).catch(e => toast('Could not change company: ' + e.message));
  }
  sheet.addEventListener('click', e => {
    if (e.target === sheet) { sheet.close(); return; }   // a tap outside the list
    const row = e.target.closest('[data-co]');
    if (row) pick(row.dataset.co);
  });
  btn.onclick = () => { if (!sheet.open) open(); };

  let back = null;
  try { back = sessionStorage.getItem(KEEP); sessionStorage.removeItem(KEEP); } catch (e) { /* none */ }
  if (back && KEEP_VIEWS.includes(back) && back !== L.view) L.go(back);
})();
