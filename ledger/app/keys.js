/* The recovery code step (Dec 22 2026). The website keeps no copy of anybody's books key, so before someone who has books goes on,
   they save a recovery code and type part of it back. Only then does the website erase the old copy of their key, if it had one.
   Used by the sign-in page (login.js), Ledger Desk (bridge.js) and "New recovery code" (server-ui.js). Also the one place for the
   sentence that says who can open a person's books: it follows what the server reports (cloud/src/own-key.js, booksPrivacy). */
(function (root) {
  'use strict';
  const WARNING = 'If you forget your password and lose your recovery code, nobody can recover your books, not even us.';
  const SENTENCES = {
    'only-you': 'Only you can open your books. If you use the AI features, what you send to them is read by the AI computer of the person who runs this website.',
    'shared': 'Only you and the people you share a company with can open your books. If you use the AI features, what you send to them is read by the AI computer of the person who runs this website.',
    'shared-copy': 'The website keeps no copy of your key. But someone you share a company with has not saved a recovery code yet, so the person who runs this website is still technically able to open what you share with them.',
    'copy': 'The website still keeps a copy of your key (for password resets), so the person who runs this website is technically able to open your books. Saving a recovery code erases that copy.',
    'no-code': 'The website keeps no copy of your key. Save a recovery code: without one, a forgotten password means your books are gone.'
  };
  const sentence = state => SENTENCES[state] || SENTENCES.copy;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CSS = '.ldk{text-align:left}.ldk h1{font-size:19px;margin:0 0 8px}.ldk p{margin:8px 0;font-size:13.5px;line-height:1.45}'
    + '.ldk .ldk-warn{border:2px solid var(--neg,#b91c1c);border-radius:8px;padding:10px 12px;font-weight:600}'
    + '.ldk .ldk-code{font:600 19px/1.6 var(--f-num,monospace);letter-spacing:.04em;background:var(--panel-2,#eef2f8);border:1px dashed var(--muted,#667);border-radius:8px;padding:12px 8px;text-align:center;margin:12px 0 8px;user-select:all}'
    + '.ldk .ldk-code span{white-space:nowrap;display:inline-block}'
    + '.ldk .ldk-row{display:flex;gap:8px;flex-wrap:wrap}.ldk .ldk-row .btn{flex:1;width:auto;margin:0;padding:10px 6px;min-height:42px}'
    + '.ldk .ldk-go{width:100%;margin-top:14px;padding:11px;min-height:44px}.ldk label{display:block;margin-top:10px;font-size:13px}'
    + '.ldk input{display:block;width:100%;box-sizing:border-box;font-size:16px;padding:9px 10px;margin-top:4px}'
    + '.ldk .ldk-two{display:flex;gap:10px}.ldk .ldk-two label{flex:1}.ldk .ldk-two input{text-transform:uppercase;font-family:var(--f-num,monospace);text-align:center}'
    + '.ldk .ldk-err{color:var(--neg,#b91c1c);min-height:19px}.ldk .ldk-foot{display:flex;justify-content:space-between;gap:10px;margin-top:12px}'
    + '#ldPrint{display:none}@media print{body>*{display:none!important}body{background:#fff!important;display:block!important}body>#ldPrint{display:block!important;color:#000;padding:24px;font:16px/1.5 sans-serif}#ldPrint b{font:700 22px monospace;letter-spacing:1px}}';

  function paper(username, code) {
    return 'Ledger Desk recovery code\r\nSign-in name: ' + username + '\r\n\r\n' + code + '\r\n\r\n' + WARNING + '\r\nKeep this somewhere safe. Anyone who has this code and can read your e-mail could get into your books.\r\n';
  }

  /* opts: { username, vault, dek, password?, post(url, body), signOut?(), replace?, cancel?() }
     Resolves with the sentence state after the server saved the code (and erased its copy). */
  function step(el, opts) {
    const V = root.LDVault, username = opts.username;
    if (!document.getElementById('ldkCss')) { const s = document.createElement('style'); s.id = 'ldkCss'; s.textContent = CSS; document.head.appendChild(s); }
    return new Promise((resolve, reject) => {
      (async () => {
        const nr = await V.newRecovery(opts.dek), code = nr.recovery, groups = code.split('-');
        const pick = () => { const a = crypto.getRandomValues(new Uint32Array(2)); const i = a[0] % 5, j = (i + 1 + a[1] % 4) % 5; return [i, j].sort(); };
        const ask = pick();
        let kept = false;
        const printed = () => { const p = document.getElementById('ldPrint'); if (p) p.remove(); };
        const $ = q => el.querySelector(q);
        const foot = () => `<div class="ldk-foot">${opts.cancel ? '<button class="link" type="button" data-k="cancel">Not now</button>' : opts.signOut ? '<button class="link" type="button" data-k="out">Sign out</button>' : '<span></span>'}</div>`;
        const wire = () => {
          const c = $('[data-k="cancel"]'); if (c) c.onclick = () => { printed(); opts.cancel(); reject(new Error('cancelled')); };
          const o = $('[data-k="out"]'); if (o) o.onclick = () => { printed(); opts.signOut(); };
        };

        function show() {
          el.innerHTML = `<div class="ldk" data-step="show">
            <h1>Save your recovery code</h1>
            <p>${opts.replace ? 'This is a new code. Your old one stops working when you finish.' : 'Your books are locked with your password. From now on this code is the only other way to open them: the website keeps no copy of your key.'}</p>
            <p class="ldk-warn">${esc(WARNING)}</p>
            <div class="ldk-code" id="ldkCode">${groups.map((g, i) => '<span>' + esc(g) + (i < 4 ? '-' : '') + '</span>').join('<wbr>')}</div>
            <div class="ldk-row"><button class="btn" type="button" data-k="save">Download</button><button class="btn" type="button" data-k="print">Print</button><button class="btn" type="button" data-k="copy">Copy</button></div>
            <p class="ldk-note">${kept ? 'Next you type part of it back.' : 'Download, print or copy it, and keep it somewhere safe (not only on this device).'}</p>
            <button class="btn primary ldk-go" type="button" data-k="next"${kept ? '' : ' disabled'}>I saved it, continue</button>
            ${foot()}</div>`;
          const done = what => { kept = true; $('[data-k="next"]').disabled = false; $('.ldk-note').textContent = what; };
          $('[data-k="save"]').onclick = () => {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([paper(username, code)], { type: 'text/plain' }));
            a.download = 'Ledger Desk recovery code - ' + username + '.txt'; document.body.appendChild(a); a.click(); a.remove();
            done('Downloaded. Keep the file somewhere safe.');
          };
          $('[data-k="print"]').onclick = () => {
            printed();
            const p = document.createElement('div'); p.id = 'ldPrint';
            p.innerHTML = `<h2>Ledger Desk recovery code</h2><p>Sign-in name: ${esc(username)}</p><p><b>${esc(code)}</b></p><p>${esc(WARNING)}</p>`;
            document.body.appendChild(p); done('Keep the printed page somewhere safe.'); window.print();
          };
          $('[data-k="copy"]').onclick = async () => {
            try { await navigator.clipboard.writeText(code); done('Copied. Paste it somewhere safe now.'); }
            catch (e) { $('.ldk-note').textContent = 'Could not copy here. Use Download or Print, or write it down and then use Download.'; }
          };
          $('[data-k="next"]').onclick = confirm;
          wire();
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
          const err = m => { $('.ldk-err').textContent = m; const b = $('[data-k="finish"]'); b.disabled = false; b.textContent = 'Check and finish'; };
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
              const r = await opts.post('/api/me/own-key', { auth: await V.authFor(username, pw), recAuth: await V.recAuthFor(username, code), vaultRec: nr.rec });
              if (!r.erased) return err('The website could not finish. Nothing was changed. Try again.');
              finished(r.privacy);
            } catch (e) { err(e.message); }
          };
          $('[data-k="finish"]').onclick = finish;
          el.querySelectorAll('input').forEach(i => { i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); finish(); } }; });
          $('[data-g="0"]').focus();
          wire();
        }

        function finished(state) {
          el.innerHTML = `<div class="ldk" data-step="done">
            <h1>Your recovery code is saved</h1>
            <p>The website holds no copy of your key.</p>
            <p>${esc(sentence(state))}</p>
            <p class="ldk-warn">${esc(WARNING)}</p>
            <button class="btn primary ldk-go" type="button" data-k="ok">Continue</button></div>`;
          $('[data-k="ok"]').onclick = () => resolve(state);
        }
        const raw = async k => btoa(String.fromCharCode.apply(null, new Uint8Array(await crypto.subtle.exportKey('raw', k))));
        show();
      })().catch(reject);
    });
  }
  root.LDKeys = { step, sentence, WARNING };
})(window);
