/* "How busy is the AI computer?" gauge for Ledger Desk (Dec 23 2026): the same chip, ring and panel as TrivediAI (cloud/site/ai/gauge.js),
   at the top of the AI chat (ai.js headRow). Data: GET /api/ai/load (cloud/src/ledger-load.js): other people's jobs arrive only as a kind of job.
   Looking is not using the AI: nothing from the books is sent. It asks about every 15 s while the chip is on screen in a visible tab,
   every 5 s while the panel is open, and not at all otherwise. Only the chip and the panel are ever redrawn here, never the chat.
   The panel hangs on <body>, so the chat being drawn again does not close it. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer;
  if (!L || !SV || !L.viewState.ai) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  const WORD = { free: 'Free', busy: 'Busy', off: 'Off' };
  const KIND = { sort: 'Sorting transactions', ask: 'Answering a question', reply: 'Writing a guest reply', check: 'Reading a check', document: 'Reading a receipt or bill',
    statement: 'Reading a statement page', explain: 'Writing a money summary', review: 'Looking for problems', voice: 'Turning voice into words', scan: 'Reading a page',
    learn: 'Saving lessons from books', forget: 'Forgetting a deleted company', other: 'Another job' };
  const APP_KIND = { hotel: { ask: 'Hotel Desk question', scan: 'Hotel Desk reading a picture', reply: 'Hotel Desk guest reply', voice: 'Hotel Desk voice to words' }, pdf: { scan: 'PdfStudio reading a page' } };
  let data = null, forFile = null, asking = false, last = 0, open = false, panel = null, chipHadFocus = false, gone = false;
  const file = () => { try { return (SV.current() || {}).file || ''; } catch (e) { return ''; } };

  function view() {
    const d = data || {};
    if (!d.can || d.online === false) return { st: 'off', tone: 'off', pct: 0, d };
    const st = d.state === 'busy' ? 'busy' : 'free', waiting = num(d.waiting) || 0;
    return { st, tone: waiting ? 'wait' : st, waiting, pct: st === 'busy' ? 100 : Math.round(num(d.gpu) || 0), d };
  }
  const words = v => WORD[v.st] + (v.waiting ? ' · ' + v.waiting + ' waiting' : '');
  function label(v) {
    return 'How busy is the AI computer: ' + (v.d.aiOff ? 'off for this company' : WORD[v.st] + (v.waiting ? ', ' + v.waiting + ' waiting' : ''));
  }
  const inner = v => '<span class="lg-ring" aria-hidden="true"><i></i></span><span class="lg-full">AI: <b>' + esc(words(v)) + '</b></span><span class="lg-word"><b>' + WORD[v.st] + '</b></span>';
  function chipHTML() {
    if (!data || gone || forFile !== file()) return '';
    const v = view();
    return '<button type="button" class="lg-chip lg-' + v.tone + '" style="--p:' + v.pct + '%" aria-haspopup="dialog" aria-expanded="' + open + '" aria-controls="lgPanel" aria-label="' + esc(label(v)) + '">' + inner(v) + '</button>';
  }
  const slot = () => '<span class="lg-slot">' + chipHTML() + '</span>';
  function drawChips() {
    document.querySelectorAll('.lg-slot').forEach(s => {
      const b = s.firstElementChild, html = chipHTML();
      if (!b || !html) { if (s.innerHTML !== html) s.innerHTML = html; return; }
      const v = view();   // changed in place, so the keyboard stays on it
      b.className = 'lg-chip lg-' + v.tone; b.style.setProperty('--p', v.pct + '%'); b.setAttribute('aria-label', label(v)); b.setAttribute('aria-expanded', String(open));
      if (b.innerHTML !== inner(v)) b.innerHTML = inner(v);
    });
  }

  function sentence(v) {
    const d = v.d;
    if (d.aiOff) return 'AI is turned off for this company, so nothing from it is sent to the AI computer. You can turn it on in Company & Backup.';
    if (d.unreachable) return 'Could not check just now. Look at your internet connection; this tries again by itself.';
    if (v.st === 'off') return d.problem === 'program' ? 'The AI computer is on, but its AI program is not running.' : d.problem === 'model' ? 'The AI computer is on, but its AI model is not downloaded yet.' : 'The AI computer is off or cannot be reached right now.';
    if (d.training) return 'It is teaching itself right now. It answers again when that is finished.';
    if (v.st === 'free') return 'Nothing is running. Answers should come right away.';
    if (!v.waiting) return 'It is working on one job. A new request waits until that one is done.';
    return (d.place ? 'You are number ' + d.place + ' in line. ' : '') + 'It does one job at a time, so new requests wait.';
  }
  const barColor = p => (p >= 85 ? 'var(--lg-red)' : p >= 60 ? 'var(--lg-amber)' : 'var(--lg-green)');
  function bar(name, p, text) {
    return '<div class="lg-row"><span>' + name + '</span><div class="lg-bar" role="progressbar" aria-label="' + name + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p + '" aria-valuetext="' + esc(text) + '"><i style="width:' + p + '%;background:' + barColor(p) + '"></i></div><em>' + esc(text) + '</em></div>';
  }
  const jobName = j => (APP_KIND[j.app] || {})[j.kind] || KIND[j.kind] || KIND.other;
  const whose = j => (j.mine ? ' (yours)' : j.app === 'hotel' || j.kind === 'forget' ? '' : ' (another person)');
  const line = (dot, text, right) => '<div class="lg-job"><span><i class="lg-dot" style="background:' + dot + '" aria-hidden="true"></i>' + esc(text) + '</span><span>' + esc(right) + '</span></div>';
  function panelHTML() {
    if (!data) return '<h2 id="lgTitle">How busy is the AI computer?</h2><p class="lg-sub">Checking…</p>';
    const v = view(), d = v.d, col = 'var(--lg-c)';
    let h = '<h2 id="lgTitle">How busy is the AI computer?</h2><p class="lg-sub">The computer that does the AI work for Ledger Desk · updates every few seconds</p>' +
      '<div class="lg-big"><div class="lg-dial" style="--p:' + v.pct + '%" aria-hidden="true"><div>' + (v.st === 'off' ? '—' : v.pct + '%') + '</div></div><div><p class="lg-t" style="color:' + col + '">' + WORD[v.st] + '</p><p class="lg-s">' + esc(sentence(v)) + '</p></div></div>';
    if (v.st !== 'off') {
      const gpu = num(d.gpu), vu = num(d.vramUsedGB), vt = num(d.vramTotalGB), cpu = num(d.cpu), ru = num(d.ramUsedGB), rt = num(d.ramTotalGB);
      const gb = (name, u, t) => bar(name, Math.min(100, Math.round(u / t * 100)), Math.round(u) + ' of ' + Math.round(t) + ' GB');
      if (gpu !== null) h += bar('Graphics use', Math.round(gpu), Math.round(gpu) + '%');
      if (vu !== null && vt) h += gb('Graphics memory', vu, vt);
      if (cpu !== null) h += bar('Processor', Math.round(cpu), Math.round(cpu) + '%');
      if (ru !== null && rt) h += gb('Memory', ru, rt);
      const jobs = Array.isArray(d.jobs) ? d.jobs : [], w = v.waiting || 0;
      h += '<hr>';
      jobs.forEach(j => { h += line(j.mine ? 'var(--lg-amber)' : 'var(--lg-green)', jobName(j) + whose(j), j.state === 'waiting' ? 'waiting' : 'working now'); });
      if (!jobs.length) h += line('var(--line)', d.training ? 'Teaching itself' : 'Nothing is running', '');
      h += line('var(--line)', 'Waiting in line', w ? w + ' waiting' + (d.place ? ' · you are number ' + d.place : '') : 'nobody');
      if (typeof d.model === 'string') h += '<p class="lg-note">' + (d.model ? 'Model loaded now: ' + esc(d.model) + '.' : 'No model is loaded right now. The first answer takes a little longer while one loads.') + '</p>';
      if (d.update) h += '<p class="lg-quiet">Graphics numbers come after the AI PC program is updated.</p>';
    }
    if (d.mac) h += '<p class="lg-quiet lg-mac">Look up payees: ' + ({ ready: 'ready', working: 'working', off: 'off' }[d.mac.state] || 'off') + '</p>';
    return h;
  }
  const chip = () => document.querySelector('.lg-chip');
  function place() {
    const b = chip(); if (!panel || !open || !b) return;
    const r = b.getBoundingClientRect(), w = Math.min(400, innerWidth - 24), top = Math.max(8, Math.min(r.bottom + 8, innerHeight - 260));
    panel.style.width = w + 'px'; panel.style.top = top + 'px'; panel.style.left = Math.max(12, Math.min(r.right - w, innerWidth - 12 - w)) + 'px';
    panel.style.maxHeight = (innerHeight - top - 12) + 'px';
  }
  function drawPanel() {
    if (!panel || !open) return;
    panel.className = 'lg-panel lg-' + view().tone;
    const html = panelHTML(); if (panel._html !== html) panel.innerHTML = panel._html = html;
    place();
  }
  function setOpen(on) {
    open = !!on && !!chip();
    if (open && !panel) {
      panel = document.createElement('div'); panel.id = 'lgPanel'; panel.tabIndex = -1;
      panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-labelledby', 'lgTitle'); document.body.appendChild(panel);
    }
    if (panel) panel.hidden = !open;
    drawChips();
    if (open) { drawPanel(); panel.focus({ preventScroll: true }); refresh(); }
  }
  const back = () => { setOpen(false); const b = chip(); if (b) b.focus({ preventScroll: true }); };

  async function refresh() {
    const f = file(); if (gone || asking || !f) return;
    asking = true; last = Date.now();
    let got;
    try { got = await SV.api('/api/ai/load?file=' + encodeURIComponent(f)); }
    catch (e) { if (e && (e.status === 403 || e.status === 404)) gone = true; got = { can: true, online: false, unreachable: true }; }
    asking = false;
    data = got; forFile = f;
    if (gone) setOpen(false);
    drawChips(); drawPanel();
  }
  const onScreen = () => !!document.querySelector('.lg-slot');
  function tick() {
    if (open && !chip()) setOpen(false);   // moved to another page
    if (document.visibilityState !== 'visible' || !onScreen()) return;
    if (forFile !== file() || Date.now() - last >= (open ? 5000 : 15000)) refresh();
  }
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', tick);

  const wasAfter = L.afterRender.ai;
  L.afterRender.ai = () => {
    if (wasAfter) wasAfter();
    if (chipHadFocus && document.activeElement === document.body && chip()) chip().focus({ preventScroll: true });
    place(); tick();
    if (data && data.aiOff && window.LedgerAI && window.LedgerAI.use() === true && Date.now() - last > 1000) refresh();   // just turned on: do not sit on "Off"
  };
  document.addEventListener('focusin', e => { chipHadFocus = !!(e.target.classList && e.target.classList.contains('lg-chip')); });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.lg-chip')) chipHadFocus = false; });
  document.addEventListener('click', e => {
    if (e.target.closest('.lg-chip')) setOpen(!open);
    else if (open && !e.target.closest('#lgPanel')) setOpen(false);
  });
  document.addEventListener('keydown', e => {
    if (!open) return;
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.preventDefault(); e.stopPropagation(); back(); }
    else if (e.key === 'Tab' && document.activeElement === panel) back();   // Tab goes on from the chip, not from the end of the page
  }, true);
  window.addEventListener('resize', place);

  window.LedgerGauge = { slot, refresh };
  if (L.view === 'ai') L.render();
})();
