/* Ledger Desk: stable hooks for an app that shows this page (the all-in-one Trivedi app), and the "start scanning" address.
   See "Hooks for a host app" in ledger/README.md. Loaded last, after the books are open. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer;
  if (!L) return;
  const canAdd = () => {
    if (!SV || SV.current().role !== 'view') return true;
    L.toast('This company was shared with you to look at only.');
    return false;
  };

  // Closes whatever is on top. false = nothing was open.
  function back() {
    const dialogs = document.querySelectorAll('dialog[open]');
    if (dialogs.length) { dialogs[dialogs.length - 1].close(); return true; }
    const category = document.getElementById('ncCancel');
    if (category) { category.click(); return true; }
    const modal = document.getElementById('modal');
    if (!modal.hidden) {
      // its own Cancel / Close button first, so a waiting question gets its "no"
      const no = [...modal.querySelectorAll('button')].find(b => /^(cancel|close)$/i.test(b.textContent.trim()));
      if (no) no.click();
      if (!modal.hidden) L.closeModal();
      return true;
    }
    const menu = document.getElementById('navBackdrop');
    if (menu && !menu.hidden) { menu.click(); return true; }
    const strip = document.querySelector('.ph-strip');
    if (strip) { strip.remove(); return true; }
    return false;
  }
  const closeAll = () => { for (let i = 0; i < 6 && back(); i++); };
  function scan() {
    closeAll();
    if (!L.views.scan || !canAdd()) return false;
    if (window.ledgerScanGo) window.ledgerScanGo();
    L.go('scan');
    return true;
  }
  function newExpense() {
    closeAll();
    if (!canAdd()) return false;
    L.txnModal(null);
    return true;
  }
  function openCompanyList() {
    closeAll();
    const button = document.getElementById('coSwitch');
    if (!button) return false;
    button.click();
    return true;
  }
  window.ledgerDesk = Object.assign(window.ledgerDesk || {}, { scan, newExpense, openCompanyList, back, backup: () => L.acts.backup(), ready: true });

  // ---------------- /books/#scan and /books/?do=scan ----------------
  function clean() {
    const url = new URL(location.href);
    if (url.hash === '#scan') url.hash = '';
    if (url.searchParams.get('do') === 'scan') url.searchParams.delete('do');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }
  addEventListener('hashchange', () => { if (location.hash === '#scan') { clean(); scan(); } });
  let asked = 0;   // noted by bridge.js, so it survives signing in on the way
  try { asked = Number(sessionStorage.getItem('ld-do-scan')) || 0; sessionStorage.removeItem('ld-do-scan'); } catch (e) { /* none */ }
  clean();
  if (Date.now() - asked < 10 * 60e3) scan();   // bridge.js noted it just now, or before the sign-in
  dispatchEvent(new CustomEvent('ledgerdesk:ready'));
})();
