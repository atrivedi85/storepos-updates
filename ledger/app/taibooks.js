/* Ledger Desk answers TrivediAI (Dec 30 2026): the screen and channel part. Rules: taibooks-rules.js (read that first).
   The TrivediAI page in another tab of this browser may ask "are books open?" and one plain money question at a time. This tab answers
   from the open books with the same code the Ledger Desk chat uses (askbooks-rules.js). Nothing is sent to the website from here.
   The first time TrivediAI asks about a company, the person is asked once, here, "Let TrivediAI ask questions about {company}?".
   The answer is kept per person per company on the website (its own flag "tai", not the AI computer's yes) and is changed in
   Company & Backup. Loaded by bridge.js after the books are unlocked, so a locked tab never answers at all. */
(function () {
  'use strict';
  const SV = window.ledgerServer, L = window.ledgerDeskApp, T = window.LedgerTaiBooks, A = window.LedgerAskBooks, R = window.LedgerChatRules;
  if (!SV || !L || !T || !A || !R || !SV.me || !SV.me.web || typeof BroadcastChannel !== 'function') return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = () => L.S, AI = () => (L.viewState && L.viewState.ai) || {}, CP = window.LedgerCardPay;
  const coName = () => (S() && S().company) || 'this company';
  const st = {}, loading = {};   // company file -> true | false | null (never asked)
  let asking = null;

  const load = file => loading[file] || (loading[file] = SV.api('/api/me/ai-use?file=' + encodeURIComponent(file)).then(r => (st[file] = r.tai === true ? true : r.tai === false ? false : null)).catch(e => { delete loading[file]; throw e; }));
  async function set(file, on) { await SV.post('/api/me/ai-use', { file, tai: on }); st[file] = on; loading[file] = Promise.resolve(on); announce(); }

  // The same window as the AI computer's question (aiconsent.js), on top of anything open. '' = closed without choosing.
  function sheet(html) {
    return new Promise(resolve => {
      const d = document.createElement('dialog'); d.className = 'aic'; d.id = 'taiAsk'; d.innerHTML = html; document.body.appendChild(d);
      let v = '';
      d.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { e.preventDefault(); v = b.dataset.v; d.close(); } });
      d.addEventListener('close', () => { d.remove(); resolve(v); });
      d.showModal();
    });
  }
  function consent(file) {
    if (asking) return asking;
    return (asking = (async () => {
      const v = await sheet(`<h2>Let TrivediAI ask questions about ${esc(coName())}?</h2>
        <p>TrivediAI is the AI chat on this website. With this on, it can ask these books plain money questions: profit, income, expenses, what you paid someone, a balance, what you owe.</p>
        <h3>Simple answers stay here</h3><p>They are worked out in this browser and shown only on this device. They are not sent anywhere and not saved in the chat.</p>
        <h3>When the AI needs a number</h3><p>TrivediAI shows you the exact words first. They are sent only if you press Send to the AI. Then they go to the AI computer run by the person who runs this website and can be read there, and the AI's answer is saved in your chat.</p>
        <p style="margin-top:12px">It only works while these books are unlocked in this browser. You can change this any time in Company &amp; Backup.</p>
        <div class="actions"><button class="btn" data-v="no">Not now</button><button class="btn primary" data-v="yes">Allow</button></div>`);
      if (v && SV.current().file === file) { try { await set(file, v === 'yes'); L.toast(v === 'yes' ? 'TrivediAI can ask about ' + coName() + '. Go back to TrivediAI and ask again.' : 'TrivediAI is off for ' + coName() + '.'); } catch (x) { L.toast(x.message); } panel(); }
      return v === 'yes';
    })().finally(() => { asking = null; }));
  }

  const books = () => ({ accounts: S().accounts, txns: S().txns, journals: L.journals ? L.journals() : [], isUncat: L.isUncat,
    isCardPay: t => !!CP && CP.isCardPay(t, L.acc(t.accountId) || {}), dups: list => (AI().h && AI().h.findDuplicates ? AI().h.findDuplicates(list) : []), waiting: () => AI().depositsWaiting && AI().depositsWaiting() });
  const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
  const responder = T.make({
    user: SV.me.username,
    unlocked: () => !!(SV.dek && S() && Array.isArray(S().accounts)),
    company: () => { const c = SV.current(); return c && c.file ? { file: c.file, name: coName() } : null; },
    yes: file => (file in st ? st[file] : load(file)),
    askYes: file => { consent(file); },
    parse: q => A.parse(q, R.makeVocab(S().accounts, S().txns), L.today()),
    answer: (u, pick) => A.answer(u, books(), L.today(), pick),
    money: A.money, book: S, rand,
  });

  const ch = new BroadcastChannel(T.CH);
  ch.onmessage = async e => { let r = null; try { r = await responder.handle(e.data); } catch (x) { /* nothing is answered */ } if (r) ch.postMessage(r); };
  // "a Ledger Desk tab is here" / "it is closing": no names, no numbers. The TrivediAI page then asks hello.
  function announce() { try { ch.postMessage({ t: T.CH + '-here', v: 1 }); } catch (e) { /* closed */ } }
  addEventListener('pagehide', () => { try { ch.postMessage({ t: T.CH + '-gone', v: 1 }); } catch (e) { /* closed */ } });
  announce();

  // ---------------- Company & Backup: the way to turn it off again ----------------
  const was = L.afterRender.settings;
  L.afterRender.settings = () => { if (was) was(); const f = SV.current().file; load(f).then(panel).catch(() => {}); };
  function panel() {
    const main = document.getElementById('main'), file = SV.current().file; if (!main || L.view !== 'settings' || !(file in st)) return;
    let box = document.getElementById('taiBox');
    if (!box) { box = document.createElement('div'); box.id = 'taiBox'; box.className = 'panel'; box.style.marginTop = '16px'; main.appendChild(box); }
    const on = st[file] === true;
    box.innerHTML = `<h2>TrivediAI</h2>
      <label style="display:flex;gap:10px;align-items:flex-start"><input type="checkbox" class="check" id="taiUse"${on ? ' checked' : ''}> <span><b>Let TrivediAI ask questions about this company</b><br><span class="small muted">${on ? 'On' : 'Off'} for ${esc(coName())}. Simple answers are shown only on this device. Anything for the AI is shown to you first and sent only if you press Send to the AI. It only works while these books are unlocked in this browser.</span></span></label>`;
    document.getElementById('taiUse').onchange = async e => {
      try { if (e.target.checked) await consent(file); else { await set(file, false); L.toast('TrivediAI is off for ' + coName() + '.'); } } catch (x) { L.toast(x.message); }
      panel();
    };
  }
  window.LedgerTaiBooksUI = { consent: () => consent(SV.current().file), state: () => st[SV.current().file] };
  if (L.view === 'settings') L.afterRender.settings();
})();
