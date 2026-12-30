/* The recovery code step (Dec 22 2026). The website keeps no copy of anybody's books key, so before someone who has books goes on,
   they save a recovery code and type part of it back. Only then does the website erase the old copy of their key, if it had one.
   Used by the sign-in page (login.js), Ledger Desk (bridge.js) and "New recovery code" (server-ui.js). Also the one place for the
   sentences that say who can open a person's books: they follow what the server reports (cloud/src/own-key.js, booksPrivacyOf). */
(function (root) {
  'use strict';
  const WARNING = 'If you forget your password and lose your recovery code, nobody can recover your books, not even us.';
  const TAKEN = 'A recovery code was already saved on another device. Use that one.';
  const AI = 'If you use the AI features, what you send to them is read by the AI computer of the person who runs this website.';
  const day = iso => { const d = new Date(iso); return iso && !isNaN(d) ? d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : 'the change'; };
  const SENTENCES = {
    'only-you': () => 'Only you can open your books. ' + AI,
    'shared': () => 'Only you and the people you share a company with can open your books. ' + AI,
    'had-copy': until => 'The website no longer keeps a copy of your key. A copy existed until ' + day(until) + '; see below.',
    'shared-copy': () => 'The website keeps no copy of your key. But someone you share a company with has not saved a recovery code yet, so the person who runs this website is still technically able to open what you share with them.',
    'copy': () => 'The website still keeps a copy of your key (for password resets), so the person who runs this website is technically able to open your books. Saving a recovery code erases that copy.',
    'no-code': () => 'The website keeps no copy of your key. Save a recovery code: without one, a forgotten password means your books are gone.'
  };
  const sentence = (state, until) => (SENTENCES[state] || SENTENCES.copy)(until);
  // the "see below" part
  const more = state => (state === 'had-copy' ? 'Your books (or a company you share) still use the same key as before, so an old backup of this website\'s database from before that date could still be used to open them. What the website holds now cannot. ' + AI : '');
  const about = (state, until) => (sentence(state, until) + ' ' + more(state)).trim();

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Always dark (owner: everything dark); the colours are the dark "Sign in to Trivedi" card's.
  const CSS = '.ldk{text-align:left;color-scheme:dark;--panel:#132033;--panel-2:#1a2a42;--ink:#e8eef7;--muted:#9fb0c7;--line:#2b3d59;--neg:#ff8d85;--accent:#7db4ff;background:#132033;color:#e8eef7;border:1px solid #2b3d59;border-radius:12px;padding:18px}'
    + '.card .ldk{border:0;padding:0;border-radius:0}.ldk-dark{background:#132033!important;color:#e8eef7!important;border-color:#2b3d59!important}.ldk-dark .ldk{border:0;padding:0}'
    + '.ldk h1,.ldk h2{font-size:19px;margin:0 0 8px;color:#e8eef7}.ldk p{margin:8px 0;font-size:13.5px;line-height:1.45}.ldk .muted{color:#9fb0c7}'
    + '.ldk .ldk-warn{border:2px solid #ff8d85;border-radius:8px;padding:10px 12px;font-weight:600}'
    + '.ldk .ldk-code{font:600 19px/1.6 var(--f-num,monospace);letter-spacing:.04em;background:#0b1526;color:#e8eef7;border:1px dashed #60779c;border-radius:8px;padding:12px 8px;text-align:center;margin:12px 0 8px;user-select:all}'
    + '.ldk .ldk-code span{white-space:nowrap;display:inline-block}'
    + '.ldk .btn{background:#1a2a42;color:#e8eef7;border:1px solid #60779c}.ldk .btn.primary{background:#1f6fd1;border-color:#1f6fd1;color:#fff}.ldk .btn.danger{color:#ff8d85;border-color:#a4565a}.ldk .btn:disabled{opacity:.45;cursor:default}'
    + '.ldk .link,.ldk a:not(.btn){color:#7db4ff}'
    + '.ldk .ldk-row{display:flex;gap:8px;flex-wrap:wrap}.ldk .ldk-row .btn{flex:1;width:auto;margin:0;padding:10px 6px;min-height:44px}'
    + '.ldk .ldk-go{width:100%;margin-top:14px;padding:11px;min-height:44px}.ldk label{display:block;margin-top:10px;font-size:13px;color:#e8eef7}'
    + '.ldk input[type=text],.ldk input[type=password]{display:block;width:100%;box-sizing:border-box;font-size:16px;padding:9px 10px;margin-top:4px;min-height:44px;background:#0b1526;color:#e8eef7;border:1px solid #60779c;border-radius:6px}'
    + '.ldk label.ldk-tick{display:flex;gap:10px;align-items:flex-start;min-height:44px;margin-top:12px;line-height:1.45;cursor:pointer}.ldk label.ldk-tick input{flex:none;width:22px;height:22px;margin:0;padding:0;accent-color:#1f6fd1}'
    + '.ldk .ldk-two{display:flex;gap:10px}.ldk .ldk-two label{flex:1}.ldk .ldk-two input[type=text]{text-transform:uppercase;font-family:var(--f-num,monospace);text-align:center}'
    + '.ldk .ldk-err{color:#ff8d85;min-height:19px}.ldk .ldk-foot{display:flex;justify-content:space-between;gap:10px;margin-top:12px}.ldk .ldk-foot .link{min-height:44px}'
    // Ledger Desk windows about keys stay dark in a light theme too: anything holding an element marked ldk-dk
    + '.modal-card:has(.ldk-dk),.panel.ldk-dk,.notice.ldk-dk{color-scheme:dark;--panel:#132033;--panel-2:#1a2a42;--bg:#0b1526;--ink:#e8eef7;--muted:#9fb0c7;--line:#2b3d59;--neg:#ff8d85;background:#132033!important;color:#e8eef7;border:1px solid #2b3d59}'
    + '.modal-card:has(.ldk-dk) h2,.panel.ldk-dk h2{color:#e8eef7}.modal-card:has(.ldk-dk) .muted,.panel.ldk-dk .muted{color:#9fb0c7}'
    + ':is(.modal-card:has(.ldk-dk),.panel.ldk-dk) .btn{background:#1a2a42;color:#e8eef7;border:1px solid #60779c;min-height:44px}'
    + ':is(.modal-card:has(.ldk-dk),.panel.ldk-dk) .btn.primary{background:#1f6fd1;border-color:#1f6fd1;color:#fff}'
    + '.modal-card:has(.ldk-dk) input{background:#0b1526;color:#e8eef7;border:1px solid #60779c;border-radius:6px;min-height:44px;font-size:16px;padding:8px 10px}'
    + '.modal-card .ldk-secret{display:flex;gap:8px;align-items:stretch}.modal-card .ldk-secret input{flex:1;min-width:0;width:auto}.modal-card .ldk-secret .btn{flex:none;width:72px;margin:0}'
    + '#ldPrint{display:none}@media print{.ldk-printing body>*{display:none!important}.ldk-printing body{background:#fff!important;display:block!important}.ldk-printing body>#ldPrint{display:block!important;color:#000;padding:24px;font:16px/1.5 sans-serif}#ldPrint b{font:700 22px monospace;letter-spacing:1px}}';
  function css() { if (!document.getElementById('ldkCss')) { const s = document.createElement('style'); s.id = 'ldkCss'; s.textContent = CSS; document.head.appendChild(s); } }

  function paper(username, code) {
    return 'Ledger Desk recovery code\r\nSign-in name: ' + username + '\r\n\r\n' + code + '\r\n\r\n' + WARNING + '\r\nKeep this somewhere safe. Anyone who has this code and can read your e-mail could get into your books.\r\n';
  }
  // What this screen can really do with the code. A page shown inside an app (not a real browser) often cannot save a file or print, and
  // fails silently. Our own Trivedi app (user agent TrivediApp) can: its helper script (shim.js, window.__trivediShim) passes copying,
  // saving and printing on to the phone. Without that helper nothing is offered that might do nothing.
  function abilities() {
    const ua = navigator.userAgent || '', ours = !!root.trivediApp || /TrivediApp/.test(ua), bridged = ours && !!root.__trivediShim;
    const other = ours ? !bridged : /; wv\)|FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|Twitter/.test(ua) || (/iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua));
    return { ours, other, save: !other && 'download' in HTMLAnchorElement.prototype, print: !other && typeof root.print === 'function', copy: bridged || !!(navigator.clipboard && navigator.clipboard.writeText) };
  }
  async function status() {
    const r = await fetch('/api/me', { credentials: 'same-origin', cache: 'no-store', headers: { 'X-LD': '1' } });
    if (r.status === 401) return { signedOut: true };
    if (!r.ok) throw new Error('Could not reach the server');
    return r.json();
  }

  /* opts: { username, vault, dek, password?, post(url, body), signOut?(), replace?, cancel?() }
     Resolves with the sentence state once a saved recovery code exists (this one, or one saved meanwhile on another device). */
  function step(el, opts) {
    const V = root.LDVault, username = opts.username;
    css();
    return new Promise((resolve, reject) => {
      (async () => {
        const first = await status();
        const printed = () => { document.documentElement.classList.remove('ldk-printing'); const p = document.getElementById('ldPrint'); if (p) p.remove(); };   // the class: only the code is printed now; every other print (invoices, reports) is untouched
        let timer = 0, over = false;
        const stop = () => { over = true; clearInterval(timer); window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); printed(); };
        const $ = q => el.querySelector(q);

        // Someone else's screen (another device or tab) got there first: this code must never be shown as if it worked.
        function taken(st) {
          stop();
          el.innerHTML = `<div class="ldk" data-step="taken">
            <h1>Recovery code already saved</h1>
            <p class="ldk-warn" role="alert">${esc(TAKEN)}</p>
            <p>If you wrote down, printed, copied or downloaded a code from <b>this</b> screen, throw it away: it does not work.</p>
            <button class="btn primary ldk-go" type="button" data-k="ok">Continue</button></div>`;
          $('[data-k="ok"]').onclick = () => resolve(st.booksPrivacy);
        }
        function signedOut() {
          stop();
          el.innerHTML = `<div class="ldk" data-step="signed-out">
            <h1>You were signed out</h1>
            <p>Your password was changed or this device was signed out. Nothing was changed here, and the code that was on this screen does not work: throw away any copy of it.</p>
            <button class="btn primary ldk-go" type="button" data-k="ok">Sign in again</button></div>`;
          $('[data-k="ok"]').onclick = () => location.reload();
        }
        if (first.signedOut) return signedOut();
        if (first.ownKey && !first.renewCode && !opts.replace) return taken(first);

        const seen = first.codeId || null;
        const nr = await V.newRecovery(opts.dek), code = nr.recovery, groups = code.split('-');
        const pick = () => { const a = crypto.getRandomValues(new Uint32Array(2)); const i = a[0] % 5, j = (i + 1 + a[1] % 4) % 5; return [i, j].sort(); };
        const ask = pick();
        let kept = false, note = '';
        // did a code get saved since this screen opened?
        async function check() {
          if (over) return true;
          if (!el.isConnected) { stop(); return true; }
          let st; try { st = await status(); } catch (e) { return false; }   // no internet: try again later
          if (over) return true;
          if (st.signedOut) { signedOut(); return true; }
          if ((st.codeId || null) === seen) return false;
          if (st.vault && st.vault.rec && st.vault.rec.ct === nr.rec.ct) { finished(st.booksPrivacy, st.booksPrivacyUntil); return true; }   // ours: only the answer got lost
          taken(st); return true;
        }
        timer = setInterval(check, 4000); window.addEventListener('focus', check); document.addEventListener('visibilitychange', check);

        const foot = () => `<div class="ldk-foot">${opts.cancel ? '<button class="link" type="button" data-k="cancel">Not now</button>' : opts.signOut ? '<button class="link" type="button" data-k="out">Sign out</button>' : '<span></span>'}</div>`;
        const wire = () => {
          const c = $('[data-k="cancel"]'); if (c) c.onclick = () => { stop(); opts.cancel(); reject(new Error('cancelled')); };
          const o = $('[data-k="out"]'); if (o) o.onclick = () => { stop(); opts.signOut(); };
        };

        function show() {
          const can = abilities(), other = can.other, canSave = can.save, canPrint = can.print, canCopy = can.copy;
          const intro = first.renewCode ? 'Your sign-in name changed, so save a new code. Your old one keeps working until you finish.'
            : opts.replace ? 'This is a new code. Your old one keeps working until you finish.'
              : 'Your books are locked with your password. This code is the only other way to open them.';
          el.innerHTML = `<div class="ldk" data-step="show">
            <h1>Save your recovery code</h1>
            <p>${esc(intro)} <b>Any recovery code you saved before stops working when you finish.</b></p>
            <p class="ldk-warn">${esc(WARNING)}</p>
            <div class="ldk-code" id="ldkCode">${groups.map((g, i) => '<span>' + esc(g) + (i < 4 ? '-' : '') + '</span>').join('<wbr>')}</div>
            <div class="ldk-row">${canSave ? '<button class="btn" type="button" data-k="save">Download</button>' : ''}${canPrint ? '<button class="btn" type="button" data-k="print">Print</button>' : ''}${canCopy ? '<button class="btn" type="button" data-k="copy">Copy</button>' : ''}</div>
            <p class="ldk-note" role="status">${esc(note || (other ? 'This page is open inside another app, which cannot save or print a file. Write the code on paper, or open trivedipos.com in Safari or Chrome.' : 'Write it on paper, or download, print or copy it. Keep it somewhere safe, not only on this device.'))}</p>
            <label class="ldk-tick"><input type="checkbox" data-k="wrote"${kept ? ' checked' : ''}><span>I saved it: I wrote it down, or I checked that the saved file or printed page is really there.</span></label>
            <button class="btn primary ldk-go" type="button" data-k="next"${kept ? '' : ' disabled'}>I saved it, continue</button>
            ${foot()}</div>`;
          const say = what => { note = what; $('.ldk-note').textContent = what; };
          $('[data-k="wrote"]').onchange = e => { kept = e.target.checked; $('[data-k="next"]').disabled = !kept; };
          if (canSave) $('[data-k="save"]').onclick = () => {
            try {
              const a = document.createElement('a');
              a.href = URL.createObjectURL(new Blob([paper(username, code)], { type: 'text/plain' }));
              a.download = 'Ledger Desk recovery code - ' + username + '.txt'; document.body.appendChild(a); a.click(); a.remove();
              say(can.ours ? 'If a file was saved, you will find it in this phone\'s files (Downloads). Check it is there, then tick the box.' : 'If a file was saved, you will find it in Downloads. Check it is there, then tick the box.');
            } catch (e) { say('This device could not save a file. Write the code on paper.'); }
          };
          if (canPrint) $('[data-k="print"]').onclick = () => {
            printed();
            const p = document.createElement('div'); p.id = 'ldPrint'; document.documentElement.classList.add('ldk-printing');
            p.innerHTML = `<h2>Ledger Desk recovery code</h2><p>Sign-in name: ${esc(username)}</p><p><b>${esc(code)}</b></p><p>${esc(WARNING)}</p>`;
            document.body.appendChild(p); say('If the page printed, keep it with your important papers, then tick the box. If nothing happened, write the code down.');
            try { window.print(); } catch (e) { say('This device could not print. Write the code on paper.'); }
          };
          if (canCopy) $('[data-k="copy"]').onclick = async () => {
            try { await navigator.clipboard.writeText(code); say('Copied. Paste it somewhere safe now, then tick the box.'); }
            catch (e) { say('Could not copy here. Write the code on paper.'); }
          };
          $('[data-k="next"]').onclick = () => { if (kept) confirm(); };
          wire(); check();
        }

        function confirm() {
          printed();
          el.innerHTML = `<div class="ldk" data-step="confirm">
            <h1>Type part of your code back</h1>
            <p>Look at the copy you saved. The code has 5 groups of 5 letters and numbers.</p>
            <div class="ldk-two">${ask.map((g, n) => `<label>Group ${g + 1}<input type="text" data-g="${n}" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>`).join('')}</div>
            ${opts.password ? '' : '<label>Your password<input type="password" data-k="pw" autocomplete="current-password"></label>'}
            <p class="ldk-warn">${esc(WARNING)}</p>
            <p class="ldk-err" role="alert"></p>
            <button class="btn primary ldk-go" type="button" data-k="finish">Check and finish</button>
            <div class="ldk-foot"><button class="link" type="button" data-k="back">Show the code again</button></div>
            ${foot()}</div>`;
          const err = m => { if (!$('.ldk-err')) return; $('.ldk-err').textContent = m; const b = $('[data-k="finish"]'); b.disabled = false; b.textContent = 'Check and finish'; };
          $('[data-k="back"]').onclick = show;
          const finish = async () => {
            const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (ask.some((g, n) => norm($(`[data-g="${n}"]`).value) !== groups[g])) return err('That doesn\'t match your code. Check your saved copy.');
            const pw = opts.password || $('[data-k="pw"]').value;
            if (!pw) return err('Type your password.');
            const b = $('[data-k="finish"]'); b.disabled = true; b.textContent = 'Checking…';
            try {
              // before anything is erased: the password and the new code must both open the same books key
              const want = await raw(opts.dek);
              let a; try { a = await raw(await V.unlockWithPassword(opts.vault, pw)); } catch (e) { return err('That password doesn\'t open your books.'); }
              if (a !== want || await raw(await V.unlockWithRecovery({ rec: nr.rec }, code)) !== want) return err('The check failed. Nothing was changed. Reload the page and try again.');
              const r = await opts.post('/api/me/own-key', { auth: await V.authFor(username, pw), recAuth: await V.recAuthFor(username, code), vaultRec: nr.rec, name: username, seen, replace: !!opts.replace });
              if (!r.erased) return err('The website could not finish. Nothing was changed. Try again.');
              finished(r.privacy, r.until);
            } catch (e) {
              if (await check()) return;
              err(e instanceof TypeError ? 'No internet. Keep this code, then press the button again.' : e.message);
            }
          };
          $('[data-k="finish"]').onclick = finish;
          el.querySelectorAll('input').forEach(i => { i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); finish(); } }; });
          $('[data-g="0"]').focus();
          wire();
        }

        function finished(state, until) {
          stop();
          el.innerHTML = `<div class="ldk" data-step="done">
            <h1>Your recovery code is saved</h1>
            ${state === 'only-you' || state === 'shared' ? '<p>The website holds no copy of your key.</p>' : ''}
            <p>${esc(sentence(state, until))}</p>
            ${more(state) ? '<p class="muted">' + esc(more(state)) + '</p>' : ''}
            <p class="ldk-warn">${esc(WARNING)}</p>
            <button class="btn primary ldk-go" type="button" data-k="ok">Continue</button></div>`;
          $('[data-k="ok"]').onclick = () => resolve(state);
        }
        const raw = async k => btoa(String.fromCharCode.apply(null, new Uint8Array(await crypto.subtle.exportKey('raw', k))));
        show();
      })().catch(reject);
    });
  }
  root.LDKeys = { step, sentence, more, about, css, WARNING, TAKEN };
})(window);
