/* "Use the AI computer for my documents" (Dec 21 2026). The AI computer is run by the person who runs this website, so nothing about
   a company goes to it (no page picture, payee list, totals or recording) until this person says yes for that company. Asked once,
   remembered per person per company on the website, changed in Company & Backup. The server refuses AI requests without it too
   (cloud/src/ai-consent.js). Loaded after the other scripts by bridge.js. */
(function () {
  'use strict';
  const SV = window.ledgerServer, L = window.ledgerDeskApp;
  if (!SV || !L || !SV.me || !SV.me.web) return;
  const RELAY = /^\/api\/ai\/(categorize|ask|check|explain|review|document|statement-page|transcribe|train-books)$/;
  const OFF = 'AI is turned off for this company. Turn it on in Company & Backup.';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const file = () => SV.current().file, coName = () => (L.S && L.S.company) || 'this company';
  let st = null, loading = null, asking = null;
  const load = () => loading || (loading = SV.api('/api/me/ai-use?file=' + encodeURIComponent(file())).then(r => (st = r)).catch(e => { loading = null; throw e; }));
  const send = SV.post;
  async function set(on) { st = await send('/api/me/ai-use', { file: file(), on }); loading = Promise.resolve(st); }

  const css = document.createElement('style');
  css.textContent = 'dialog.aic{border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--ink);padding:20px;width:min(520px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto}'
    + 'dialog.aic a{color:var(--accent)}dialog.aic::backdrop{background:rgba(0,0,0,.5)}dialog.aic h2{margin:0 0 10px;font-size:19px}dialog.aic h3{margin:12px 0 4px;font-size:14px}dialog.aic p{margin:0;font-size:14px;line-height:1.45}'
    + 'dialog.aic .actions{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:18px}dialog.aic .actions .btn{min-height:40px}';
  document.head.appendChild(css);
  // A window of its own (on top of anything already open). Resolves with the value of the button pressed, '' for Escape.
  function sheet(html) {
    return new Promise(resolve => {
      const d = document.createElement('dialog'); d.className = 'aic'; d.innerHTML = html; document.body.appendChild(d);
      let v = '';
      d.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { e.preventDefault(); v = b.dataset.v; d.close(); } });
      d.addEventListener('close', () => { d.remove(); resolve(v); });
      d.showModal();
    });
  }
  async function consent() {
    const v = await sheet(`<h2>Use the AI computer for ${esc(coName())}?</h2>
      <p>The AI features send parts of this company's books to another computer to be read.</p>
      <h3>What is sent</h3><p>Only what the thing you ask for needs: statement, check, bill or receipt pages; payee names, memos and amounts; account and category names; balances and totals; your notes for the AI and your question; your voice if you use the microphone.</p>
      <h3>Who reads it</h3><p>An AI computer run by the person who runs this website. What is sent can be read on that computer.</p>
      <h3>What is kept</h3><p>The website passes it along without saving it. The Ledger Desk AI program does not save your pages or questions; a voice recording is held in a file only while it is turned into text, then deleted. Its log notes the kind of job and the time.</p>
      <p style="margin-top:12px">You can change this any time in Company &amp; Backup.</p>
      <div class="actions"><button class="btn" data-v="no">Not now</button><button class="btn primary" data-v="yes">Allow</button></div>`);
    if (v) await set(v === 'yes');
    return v === 'yes';
  }
  async function offNotice() {
    const v = await sheet(`<h2>AI is turned off for this company</h2><p>Nothing was sent to the AI computer. <a href="#" data-v="on">Turn it on for ${esc(coName())}</a></p>
      <div class="actions"><button class="btn primary" data-v="close">Close</button></div>`);
    return v === 'on' ? consent() : false;
  }
  // May this company's details be sent now? Asks the first time. quiet = it started by itself, so say nothing when it is off.
  function ready(quiet) {
    if (asking) return asking;
    return (asking = (async () => {
      try { await load(); } catch (e) { L.toast('Could not check the AI setting. Nothing was sent.'); return false; }
      if (st.use === true) return true;
      if (st.use === null) return consent();
      return quiet ? false : offNotice();
    })().finally(() => { asking = null; }));
  }
  // A second yes, only for "Look up payees": names typed into an internet search. Off until this person says so for this company.
  async function setLookup(on) { st = await send('/api/me/ai-use', { file: file(), lookup: on }); loading = Promise.resolve(st); }
  async function lookupConsent() {
    const v = await sheet(`<h2>Look up payees on the internet for ${esc(coName())}?</h2>
      <p>Payee names from these books, and the town the bank prints next to them, will be typed into an internet search. Amounts, dates and account numbers are never sent.</p>
      <p style="margin-top:10px">Checks, transfers, tax payments and names that look like a person are not searched.</p>
      <p style="margin-top:10px">You can change this any time in Company &amp; Backup.</p>
      <div class="actions"><button class="btn" data-v="no">Not now</button><button class="btn primary" data-v="yes">Allow</button></div>`);
    if (v !== 'yes') return false;
    try { await setLookup(true); } catch (x) { L.toast(x.message + ' Nothing was sent.'); return false; }
    return true;
  }
  async function lookupReady() {
    try { loading = null; await load(); } catch (e) { L.toast('Could not check the setting. Nothing was sent.'); return false; }
    return st.lookup === true ? true : lookupConsent();
  }
  // what has been said yes to, without asking anything (for work that starts by itself)
  async function allowed() { try { loading = null; await load(); } catch (e) { return { ai: false, web: false, failed: true }; } return { ai: st.use === true, web: st.lookup === true, askedAi: st.use !== null, askedWeb: st.lookup === true || st.lookup === false }; }
  window.LedgerAI = { ready, lookupReady, allowed, isOff: () => !!st && st.use === false, use: () => (st ? st.use : undefined), OFF };
  // The last line of defence: no AI request leaves this browser without a yes, whichever screen made it.
  SV.post = async (url, body, headers) => {
    if (!RELAY.test(url)) return send(url, body, headers);
    if (!(await ready(true))) { const e = new Error(OFF); e.aiOff = true; throw e; }
    return send(url, url === '/api/ai/train-books' ? Object.assign({ file: file() }, body) : body, Object.assign({ 'x-ld-co': file() }, headers || {}));
  };
  load().then(() => { if ((st.use === false && (L.view === 'ai' || L.view === 'settings')) || (st.use !== true && (L.view === 'accounts' || L.view === 'dashboard'))) L.render(); }).catch(() => {});

  // ---------------- Company & Backup ----------------
  const was = L.afterRender.settings;
  L.afterRender.settings = () => { if (was) was(); load().then(panel).catch(() => {}); };
  function panel() {
    const main = document.getElementById('main'); if (!main || L.view !== 'settings') return;
    let box = document.getElementById('aicBox');
    if (!box) { box = document.createElement('div'); box.id = 'aicBox'; box.className = 'panel'; box.style.marginTop = '16px'; main.appendChild(box); }
    box.innerHTML = `<h2>AI computer</h2>
      <label style="display:flex;gap:10px;align-items:flex-start"><input type="checkbox" class="check" id="aicUse"${st.use === true ? ' checked' : ''}> <span><b>Use the AI computer for my documents</b><br><span class="small muted">${st.use === true ? 'On' : 'Off'} for ${esc(coName())}. The AI computer is run by the person who runs this website. With this off, nothing from this company is sent to it.</span></span></label>
      <label style="display:flex;gap:10px;align-items:flex-start;margin-top:14px"><input type="checkbox" class="check" id="aicLookup"${st.lookup === true ? ' checked' : ''}> <span><b>Look up payees on the internet</b><br><span class="small muted">${st.lookup === true ? 'On' : 'Off'} for ${esc(coName())}. Payee names from these books, and the town the bank prints next to them, will be typed into an internet search. Amounts, dates and account numbers are never sent.</span></span></label>
      ${st.askTrain ? `<label style="display:flex;gap:10px;align-items:flex-start;margin-top:14px"><input type="checkbox" class="check" id="aicTrain"${st.trainOk ? ' checked' : ''}> <span><b>Let the site owner teach the AI computer from this company</b><br><span class="small muted">${st.trainOk ? 'On' : 'Off'}. If on, the site owner can send its categorized transactions (dates, payees, memos, amounts, account and category names) to be kept on the AI computer and learned from.</span></span></label>` : ''}
      ${st.role === 'owner' && st.taught ? '<p style="margin:14px 0 0"><button class="btn" id="aicForget">Delete what was learned from this company</button></p>' : ''}`;
    document.getElementById('aicUse').onchange = async e => {
      const on = e.target.checked;
      try { if (on && !(await consent())) { panel(); return; } if (!on) { await set(false); L.toast('AI is off for ' + coName() + '.'); } panel(); } catch (x) { L.toast(x.message); panel(); }
    };
    document.getElementById('aicLookup').onchange = async e => {
      const on = e.target.checked;
      try { if (on) await lookupConsent(); else { await setLookup(false); L.toast('Internet look-up is off for ' + coName() + '.'); } } catch (x) { L.toast(x.message); }
      panel();
    };
    const t = document.getElementById('aicTrain');
    if (t) t.onchange = async () => { try { await send('/api/companies/ai-training', { file: file(), ok: t.checked }); st.trainOk = t.checked; } catch (x) { L.toast(x.message); } panel(); };
    const f = document.getElementById('aicForget');
    if (f) f.onclick = async () => {
      if (!(await L.confirmBox('Delete what was learned from ' + coName() + '?', 'The transactions kept on the AI computer from this company are removed. A model already trained with them forgets them at its next training.', 'Delete', true))) return;
      try { const r = await send('/api/companies/ai-forget', { file: file(), company: coName() }); st.taught = false; st.trainOk = false; L.toast(r.waiting ? 'The AI computer is off. It will delete them when it is next connected.' : 'Deleted from the AI computer.'); } catch (x) { L.toast(x.message); }
      panel();
    };
  }
  if (L.view === 'settings') L.afterRender.settings();
})();
