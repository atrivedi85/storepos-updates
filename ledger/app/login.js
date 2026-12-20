(function () {
  'use strict';
  const $ = id => document.getElementById(id), V = window.LDVault;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let mode = 'login';
  const params = new URLSearchParams(location.search);
  // After signing in, go back to the page that sent the person here (only places on this website)
  // Our own sign-in / sign-up pages live on trivedipos.com at /signin and /signup (they serve this same card). Going into Ledger Desk uses /books/login.
  const ONSITE = location.pathname === '/signin' || location.pathname === '/signup';
  const LOGINPATH = ONSITE ? '/signin' : '/books/login';
  const DEFNEXT = ONSITE ? '/account' : '/books/';
  const NEXT = (() => { const n = params.get('next') || ''; return /^\/(?!\/)[A-Za-z0-9_\-./?=&%]*$/.test(n) && !/^\/(books\/(login|invite)|sign(in|up))/.test(n) ? n : DEFNEXT; })();
  // The name at the top of the sign-in card follows where the person is going (Dec 8, owner: the home page's Sign in showed "Ledger Desk").
  // The same Trivedi account opens every app, so a sign-in for the home page, /account or another app says so instead of "Ledger Desk".
  const APPNAME = (() => { if (ONSITE) return 'Trivedi POS'; const n = NEXT; return /^\/books(\/|$)/.test(n) ? 'Ledger Desk' : /^\/pdfstudio/.test(n) ? 'PdfStudio' : /^\/hotel/.test(n) ? 'Hotel Desk' : /^\/pos/.test(n) ? 'Store POS' : /^\/draft/.test(n) ? 'DraftStudio' : /^\/math/.test(n) ? 'Kids Math' : /^\/flyfast/.test(n) ? 'FlyFast' : 'Trivedi POS'; })();
  try { document.querySelectorAll('.brand-name').forEach(e => { e.textContent = APPNAME; }); if ($('sub') && /Trivedi account/.test($('sub').textContent)) $('sub').textContent = APPNAME === 'Trivedi POS' ? 'One account for all your Trivedi POS apps' : 'Sign in with your Trivedi account'; } catch (e) { /* keep the default */ }
  const code = location.pathname === '/books/invite' ? params.get('code') || '' : '';
  const post = (url, body) => fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-LD': '1' }, body: JSON.stringify(body) })
    .then(async r => { let d = {}; try { d = await r.json(); } catch (e) {} if (!r.ok) throw new Error(d.error || 'Could not reach the server'); return d; });
  // "Email or user name": the sign-in value is made with the user name, so an email is first turned into it
  const resolveName = async id => { const t = String(id || '').trim().toLowerCase(); if (!t) return t; try { return (await post('/api/login/resolve', { id: t })).username || t; } catch (e) { return t; } };
  function newPassword(btn, sub) {
    $('pw2Row').hidden = false; $('tip').hidden = true; $('lockNote').hidden = false; $('go').textContent = btn; $('pw').autocomplete = 'new-password'; $('sub').textContent = sub;
    $('pw').parentElement.firstChild.textContent = 'Password (at least 10 characters)';
    $('user').placeholder = 'letters or numbers, e.g. raj'; $('user').parentElement.firstChild.textContent = 'User name';
  }
  if (!window.crypto || !crypto.subtle || !window.CompressionStream) {
    $('f').innerHTML = '<p class="err">This browser is too old for Ledger Desk\'s locked books. Use a current Microsoft Edge or Google Chrome, and open the https:// address (not http://).</p>';
    return;
  }
  // true on trivedipos.com (the website keeps a copy of each books key: no recovery codes). false on a Windows Ledger Desk Server, where the recovery code is still the only way back in.
  let KEYCOPY = !!(params.get('signup') === '1' || params.get('reset') || params.get('verify'));
  async function start() {
    if (params.get('reset') || params.get('verify') || params.get('signup') === '1') return;
    if (code) {
      try {
        const d = await post('/api/invite/check', { code });
        mode = 'invite'; $('invite').hidden = false; newPassword('Create my account', 'Invitation');
        if (d.name) { $('iName').value = d.name; $('invMsg').textContent = 'Hi ' + d.name + '! You were invited to use Ledger Desk. Your books are private: other people who use Ledger Desk cannot see your companies.'; }
        $('invMsg').textContent += ' This invite works once and expires ' + new Date(d.expires).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) + '.';
        ($('iName').value ? $('iCo') : $('iName')).focus();
      } catch (e) { $('err').textContent = e.message; $('user').focus(); }
      return;
    }
    try {
      const d = await fetch('/api/setup-needed', { credentials: 'same-origin' }).then(r => r.json()); KEYCOPY = KEYCOPY || !!d.keyCopy;
      if (mode !== 'login') return;
      if (d.needed) { mode = 'setup'; $('setup').hidden = false; newPassword('Create my login', 'First-time setup'); $('name').focus(); }
      else if ((location.pathname === '/books/login' || location.pathname === '/signin') && params.get('recover') === '1') (KEYCOPY ? showForgotEmail : showForgot)();
      else $('user').focus();
    } catch (e) { $('err').textContent = 'Could not reach the Ledger Desk server.'; }
  }
  start();
  const HEAD = sub => `<div class="brand"><div class="mark" aria-hidden="true"><span></span><span></span><span></span></div><div><div class="brand-name">Trivedi POS</div><div class="brand-co" style="color:var(--muted)">${esc(sub)}</div></div></div>`;
  const rawKey = async dek => { const b = new Uint8Array(await crypto.subtle.exportKey('raw', dek)); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
  const keepCopy = async dek => { try { await post('/api/me/escrow', { dek: await rawKey(dek) }); } catch (e) { /* tried again next time */ } };
  const backLink = () => '<a href="' + LOGINPATH + (NEXT !== DEFNEXT ? '?next=' + encodeURIComponent(NEXT) : '') + '">Back to sign in</a>';

  // ----- new account: email + password; the owner approves it -----
  function showSignup() {
    mode = 'recover';
    $('f').innerHTML = HEAD('Create your account') + `
      <h1 style="font-size:19px">Create your Trivedi account</h1>
      <p class="muted small" style="margin:6px 0 0">One account for the Trivedi POS apps. After you confirm your email, the owner approves your account and turns on the apps you need.</p>
      <label class="field">Your name<input type="text" id="sName" autocomplete="name" maxlength="80"></label>
      <label class="field">Email (this is your sign-in name)<input type="email" id="sEmail" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="100"></label>
      <label class="field">Password (at least 10 characters)<input type="password" id="sPw" autocomplete="new-password"></label>
      <label class="field">Type the password again<input type="password" id="sPw2" autocomplete="new-password"></label>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" id="go" type="submit">Create my account</button>
      <p class="tip">Already have an account? ${backLink()}</p>`;
    const err = m => { $('err').textContent = m; $('go').disabled = false; $('go').textContent = 'Create my account'; };
    // Opened from a friend's PdfStudio invite (Dec 8): say who invited them and fill in the email the invite went to
    const friend = /^[A-Za-z0-9_-]{20,64}$/.test(params.get('friend') || '') ? params.get('friend') : '';
    let friendEmail = '';
    if (friend) post('/api/friend/check', { code: friend }).then(d => {
      friendEmail = d.email || ''; if (friendEmail && !$('sEmail').value) $('sEmail').value = friendEmail;
      const p = $('f').querySelector('p.muted'); if (p) p.innerHTML = '<b>' + esc(d.from || 'A friend') + '</b> invited you to PdfStudio. Make your free account below: it is ready to use right away.';
    }).catch(x => { const p = $('f').querySelector('p.muted'); if (p) p.textContent = x.message; });
    $('f').onsubmit = async e => {
      e.preventDefault(); $('err').textContent = '';
      const name = $('sName').value.trim(), email = $('sEmail').value.trim().toLowerCase(), pw = $('sPw').value;
      if (name.length < 2) return err('Type your name.');
      if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email)) return err('Type your full email address.');
      if (pw !== $('sPw2').value) return err('The two passwords are not the same.');
      const bad = V.passwordProblem(pw); if (bad) return err(bad);
      $('go').disabled = true; $('go').textContent = 'Making your account…';
      try {
        const nv = await V.newVault(pw);
        const r = await post('/api/signup', { name, email, auth: await V.authFor(email, pw), recAuth: await V.recAuthFor(email, nv.recovery), vault: nv.vault, dek: await rawKey(nv.dek), friend: friend || undefined });
        if (r.ready) return showRecovery(nv.recovery, email, 'Your account is ready.', 'Your account is ready. Sign in with <b>' + esc(email) + '</b> and the password you just chose.<br><br><a class="btn primary" style="display:block;text-align:center;text-decoration:none" href="/pdfstudio/app/">Open PdfStudio in this browser</a><br><a class="btn" style="display:block;text-align:center;text-decoration:none;color:inherit" href="/pdfstudio/">Download PdfStudio for Windows</a>', 'You\'re all set');
        showRecovery(nv.recovery, email, 'Your account is made.', r.sent
          ? 'Next: open the link we just emailed to <b>' + esc(email) + '</b> to confirm your address (check spam if you don\'t see it). The owner then approves your account and you get an email.'
          : 'The owner will approve your account. You\'ll get an email when it\'s ready.');
      } catch (x) { err(x.message); }
    };
    $('sName').focus();
  }
  $('signup').onclick = showSignup;

  // ----- forgot password: email a reset link -----
  function showForgotEmail() {
    mode = 'recover';
    const typed = $('user') ? $('user').value : '';
    $('f').innerHTML = HEAD('Forgot your password') + `
      <h1 style="font-size:19px">Reset your password</h1>
      <p class="muted small" style="margin:6px 0 0">Type the email of your account. We'll email you a link to choose a new password.</p>
      <label class="field">Email<input type="email" id="fEmail" autocomplete="email" autocapitalize="off" spellcheck="false" value="${esc(typed.includes('@') ? typed : '')}"></label>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" id="go" type="submit">Email me a reset link</button>
      <p class="tip">${KEYCOPY ? '' : '<button class="link" type="button" id="useCode">Use my recovery code instead</button><br>'}${backLink()}</p>`;
    if ($('useCode')) $('useCode').onclick = showForgot;
    $('f').onsubmit = async e => {
      e.preventDefault(); $('err').textContent = ''; $('go').disabled = true;
      try {
        const r = await post('/api/forgot', { email: $('fEmail').value.trim() });
        if (r.mailOff) { $('err').textContent = 'Email isn\'t set up on this website yet. Ask the owner to reset your password.'; $('go').disabled = false; return; }
        $('f').innerHTML = HEAD('Forgot your password') + `<h1 style="font-size:19px">Check your email</h1><p class="muted small" style="margin:6px 0 0">If an account uses <b>${esc($('fEmail') ? $('fEmail').value : '')}</b>, we sent it a link to choose a new password. It works for 30 minutes. Check spam if you don't see it.</p><p class="tip">${backLink()}</p>`;
      } catch (x) { $('err').textContent = x.message; $('go').disabled = false; }
    };
    $('fEmail').focus();
  }

  // ----- the link from the reset email -----
  async function showReset(token) {
    mode = 'recover';
    let info; try { info = await post('/api/reset/check', { token }); } catch (x) { $('f').innerHTML = HEAD('Reset your password') + `<p class="err">${esc(x.message)}</p><p class="tip">${backLink()}</p>`; return; }
    $('f').innerHTML = HEAD(info.username) + `
      <h1 style="font-size:19px">Choose a new password</h1>
      <p class="muted small" style="margin:6px 0 0">Hi ${esc(info.name)}. ${info.dek ? 'Your books stay as they are.' : ''}</p>
      <label class="field">New password (at least 10 characters)<input type="password" id="rPw" autocomplete="new-password"></label>
      <label class="field">New password again<input type="password" id="rPw2" autocomplete="new-password"></label>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" id="go" type="submit">Save new password</button>`;
    const err = m => { $('err').textContent = m; $('go').disabled = false; $('go').textContent = 'Save new password'; };
    $('f').onsubmit = async e => {
      e.preventDefault(); $('err').textContent = '';
      const pw = $('rPw').value; if (pw !== $('rPw2').value) return err('The two passwords are not the same.');
      const bad = V.passwordProblem(pw); if (bad) return err(bad);
      $('go').disabled = true; $('go').textContent = 'Saving…';
      try {
        const username = info.username, auth = await V.authFor(username, pw);
        const body = { token, auth };
        if (info.dek) { const dek = await crypto.subtle.importKey('raw', Uint8Array.from(atob(info.dek), c => c.charCodeAt(0)), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']); body.vaultPw = await V.passwordWrap(dek, pw); }
        await post('/api/reset', body);
        $('go').textContent = 'Signing in…';
        const r = await post('/api/login', { username, auth });   // a normal sign-in, so two-step sign-in still applies
        if (r.need2fa) { show2fa(r, username, pw, auth); return; }
        await finishSignIn(r, username, pw, auth);
      } catch (x) { err(x.message); }
    };
    $('rPw').focus();
  }

  // ----- the link from the confirm-email message -----
  async function showVerify(token) {
    mode = 'recover';
    try {
      const r = await post('/api/signup/verify', { token });
      $('f').innerHTML = HEAD('Email confirmed') + `<h1 style="font-size:19px">Thanks${r.name ? ', ' + esc(r.name) : ''}!</h1><p class="muted small" style="margin:6px 0 0">Your email is confirmed. ${r.pending ? 'The owner will approve your account; you\'ll get an email when it\'s ready.' : 'You can sign in now.'}</p><p class="tip">${backLink()}</p>`;
    } catch (x) { $('f').innerHTML = HEAD('Confirm your email') + `<p class="err">${esc(x.message)}</p><p class="tip">${backLink()}</p>`; }
  }
  if (params.get('reset')) showReset(params.get('reset'));
  else if (params.get('verify')) showVerify(params.get('verify'));
  else if (params.get('signup') === '1' || location.pathname === '/signup') showSignup();

  // ----- show the recovery code once -----
  // Dec 15 2026 (owner): the recovery code is no longer shown or asked for. A forgotten password is fixed by the e-mail reset link or by the owner
  // (People and logins); the books open again from the key copy the website keeps. So this now only shows what comes next.
  function showRecovery(rec, username, note, after, title) {
    $('f').onsubmit = e => e.preventDefault();
    if (KEYCOPY) { if (after) { $('f').innerHTML = HEAD('Account made') + `<h1 style="font-size:19px">${title || 'Almost there'}</h1><p class="muted small" style="margin:6px 0 0">${after}</p><p class="tip">${backLink()}</p>`; return; } location.href = NEXT; return; }
    // below: the "Save your recovery code" screen, now only on a Windows Ledger Desk Server
    $('f').innerHTML = `<div class="brand"><div class="mark" aria-hidden="true"><span></span><span></span><span></span></div><div><div class="brand-name">${esc(APPNAME)}</div><div class="brand-co" style="color:var(--muted)">${esc(username)}</div></div></div>
      <h1 style="font-size:19px">Save your recovery code</h1>
      <p class="muted small" style="margin:6px 0 0">${note || 'Your books are locked with your password.'} If you forget your password, "Forgot your password?" emails you a reset link. Keep this code as a backup: it also unlocks your books if email ever can't. It won't be shown again.</p>
      <div class="code" id="rc">${esc(rec)}</div>
      <div class="row2"><button class="btn" type="button" id="rcCopy">Copy</button><button class="btn" type="button" id="rcSave">Save as a file</button></div>
      <p class="small" style="margin:12px 0 4px"><b>Email it to yourself</b> (it opens your own email with the code filled in; the server never sees it):</p>
      <div class="row2"><a class="btn" id="rcGmail" target="_blank" rel="noopener" style="text-align:center;text-decoration:none;color:inherit">Gmail</a><a class="btn" id="rcOutlook" target="_blank" rel="noopener" style="text-align:center;text-decoration:none;color:inherit">Outlook</a><a class="btn" id="rcMail" style="text-align:center;text-decoration:none;color:inherit">Mail app</a></div>
      <label class="small" style="display:flex;gap:8px;align-items:center;margin-top:14px"><input type="checkbox" class="check" id="rcOk"> I saved it (written down, emailed to myself, or in a file that's not on this server).</label>
      <button class="btn primary" type="button" id="rcGo" disabled>Open Ledger Desk</button>`;
    $('rcCopy').onclick = () => navigator.clipboard.writeText(rec).then(() => { $('rcCopy').textContent = 'Copied'; });
    $('rcSave').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['Ledger Desk recovery code for ' + username + '\r\n\r\n' + rec + '\r\n\r\nKeep this somewhere safe. It is the only way to unlock your books if you forget your password.\r\n'], { type: 'text/plain' }));
      a.download = 'Ledger Desk recovery code - ' + username + '.txt'; document.body.appendChild(a); a.click(); a.remove();
    };
    { const m = V.recoveryMail(username, rec); $('rcGmail').href = m.gmail; $('rcOutlook').href = m.outlook; $('rcMail').href = m.mailto; }
    $('rcOk').onchange = () => { $('rcGo').disabled = !$('rcOk').checked; };
    if (after) { $('rcGo').textContent = 'Done'; $('rcGo').onclick = () => { $('f').innerHTML = HEAD('Account made') + `<h1 style="font-size:19px">${title || 'Almost there'}</h1><p class="muted small" style="margin:6px 0 0">${after}</p><p class="tip">${backLink()}</p>`; }; }
    else $('rcGo').onclick = () => { location.href = NEXT; };
  }

  // ----- after the owner reset the password of a login that has no books: just choose a new password (no recovery code to ask for) -----
  function showNewPassword(username, tempAuth, keyCopy) {
    mode = 'recover';
    $('f').innerHTML = `<div class="brand"><div class="mark" aria-hidden="true"><span></span><span></span><span></span></div><div><div class="brand-name">${esc(APPNAME)}</div><div class="brand-co" style="color:var(--muted)">${esc(username)}</div></div></div>
      <h1 style="font-size:19px">Choose a new password</h1>
      <p class="muted small" style="margin:6px 0 0">Your password was reset. The temporary password worked. Now choose your own password; you will use it from now on.</p>
      <label class="field">New password (at least 10 characters)<input type="password" id="rPw" autocomplete="new-password"></label>
      <label class="field">New password again<input type="password" id="rPw2" autocomplete="new-password"></label>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" id="go" type="submit">Save new password</button>`;
    const err = m => { $('err').textContent = m; $('go').disabled = false; $('go').textContent = 'Save new password'; };
    $('f').onsubmit = async e => {
      e.preventDefault(); $('err').textContent = '';
      const pw = $('rPw').value; if (pw !== $('rPw2').value) return err('The two passwords are not the same.'); const bad = V.passwordProblem(pw); if (bad) return err(bad);
      $('go').disabled = true; $('go').textContent = 'Saving…';
      try {
        if (keyCopy) {   // same books key, locked again with the new password
          const dek = await crypto.subtle.importKey('raw', Uint8Array.from(atob(keyCopy), c => c.charCodeAt(0)), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
          await post('/api/password', { old: tempAuth, auth: await V.authFor(username, pw), vaultPw: await V.passwordWrap(dek, pw) });
          await V.keepKey(username, dek); location.href = NEXT; return;
        }
        const nv = await V.newVault(pw);
        await post('/api/vault/restart', { old: tempAuth, auth: await V.authFor(username, pw), recAuth: await V.recAuthFor(username, nv.recovery), vault: nv.vault });
        await V.keepKey(username, nv.dek); await keepCopy(nv.dek); location.href = NEXT;
      } catch (x) { err(x.message); }
    };
    $('rPw').focus();
  }

  // ----- after a password reset: unlock with the recovery code -----
  function showRecover(username, tempAuth, vault) {
    mode = 'recover';
    $('f').innerHTML = `<div class="brand"><div class="mark" aria-hidden="true"><span></span><span></span><span></span></div><div><div class="brand-name">${esc(APPNAME)}</div><div class="brand-co" style="color:var(--muted)">${esc(username)}</div></div></div>
      <h1 style="font-size:19px">Unlock your books</h1>
      <p class="muted small" style="margin:6px 0 0">Your password was reset. This login has books from before the website kept a key copy, so this one time it needs the recovery code you saved when you made your account. Then choose a new password.</p>
      <label class="field">Recovery code<input type="text" id="rCode" autocomplete="off" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" style="font-family:var(--f-num)"></label>
      <label class="field">New password (at least 10 characters)<input type="password" id="rPw" autocomplete="new-password"></label>
      <label class="field">New password again<input type="password" id="rPw2" autocomplete="new-password"></label>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" id="go" type="submit">Unlock and save new password</button>
      <p class="tip"><button class="link" type="button" id="lost">I lost my recovery code</button></p>`;
    const err = m => { $('err').textContent = m; $('go').disabled = false; $('go').textContent = 'Unlock and save new password'; };
    const pwOk = () => { const p = $('rPw').value; if (p !== $('rPw2').value) { err('The two passwords are not the same.'); return null; } const bad = V.passwordProblem(p); if (bad) { err(bad); return null; } return p; };
    $('f').onsubmit = async e => {
      e.preventDefault(); $('err').textContent = '';
      const pw = pwOk(); if (!pw) return;
      $('go').disabled = true; $('go').textContent = 'Unlocking…';
      let dek; try { dek = await V.unlockWithRecovery(vault, $('rCode').value); } catch (x) { return err('That recovery code isn\'t right. Check it and try again.'); }
      try {
        await post('/api/password', { old: tempAuth, auth: await V.authFor(username, pw), vaultPw: await V.passwordWrap(dek, pw) });
        await V.keepKey(username, dek); location.href = NEXT;
      } catch (x) { err(x.message); }
    };
    $('lost').onclick = async () => {
      $('err').textContent = '';
      const pw = pwOk(); if (!pw) { if (!$('rPw').value) err('First type a new password above, then click "I lost my recovery code" again.'); return; }
      if (!confirm('Without the recovery code, your old books can\'t be unlocked by anyone. They will be set aside (not deleted) and you\'ll start with empty books. Continue?')) return;
      try {
        const nv = await V.newVault(pw);
        await post('/api/vault/restart', { old: tempAuth, auth: await V.authFor(username, pw), recAuth: await V.recAuthFor(username, nv.recovery), vault: nv.vault });
        await V.keepKey(username, nv.dek);
        await keepCopy(nv.dek); showRecovery(nv.recovery, username, 'You have a new key.');
      } catch (x) { err(x.message); }
    };
    $('rCode').focus();
  }

  function showForgot() {
    mode = 'recover';
    const typed = $('user').value;
    const fromPdfStudio = NEXT === '/pdfstudio/app/';
    const signInUrl = fromPdfStudio ? NEXT : LOGINPATH + '?next=' + encodeURIComponent(NEXT);
    $('f').innerHTML = `<div class="brand"><div class="mark" aria-hidden="true"><span></span><span></span><span></span></div><div><div class="brand-name">${esc(APPNAME)}</div><div class="brand-co" style="color:var(--muted)">Forgot your password</div></div></div>
      <h1 style="font-size:19px">Reset with your recovery code</h1>
      <p class="muted small" style="margin:6px 0 0">Type the recovery code you saved when you made your account, then choose a new password. Your books stay exactly as they are.</p>
      <label class="field">Email or user name<input type="text" id="fUser" autocomplete="username" autocapitalize="off" spellcheck="false" value="${esc(typed)}"></label>
      <label class="field">Recovery code<input type="text" id="rCode" autocomplete="off" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" style="font-family:var(--f-num)"></label>
      <label class="field">New password (at least 10 characters)<input type="password" id="rPw" autocomplete="new-password"></label>
      <label class="field">New password again<input type="password" id="rPw2" autocomplete="new-password"></label>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" id="go" type="submit">Save new password</button>
      <p class="tip">Lost the recovery code too? Ask the owner to reset your password. Without the code your old books can't be unlocked, and you'll start with empty books.<br><a href="${signInUrl}">${fromPdfStudio ? 'Back to PdfStudio sign-in' : 'Back to sign in'}</a></p>`;
    const err = m => { $('err').textContent = m; $('go').disabled = false; $('go').textContent = 'Save new password'; };
    $('f').onsubmit = async e => {
      e.preventDefault(); $('err').textContent = '';
      const username = await resolveName($('fUser').value), pw = $('rPw').value;
      if (pw !== $('rPw2').value) return err('The two passwords are not the same.');
      const bad = V.passwordProblem(pw); if (bad) return err(bad);
      $('go').disabled = true; $('go').textContent = 'Checking…';
      try {
        const recAuth = await V.recAuthFor(username, $('rCode').value);
        const r = await post('/api/recover/check', { username, recAuth });
        const dek = await V.unlockWithRecovery({ rec: r.rec }, $('rCode').value);
        await post('/api/recover', { username, recAuth, auth: await V.authFor(username, pw), vaultPw: await V.passwordWrap(dek, pw) });
        await V.keepKey(username, dek); location.href = NEXT;
      } catch (x) { err(x.message === 'wrong' ? 'That recovery code isn\'t right.' : x.message); }
    };
    ($('fUser').value ? $('rCode') : $('fUser')).focus();
  }
  if ($('forgot')) $('forgot').onclick = showForgotEmail;

  // Two-step sign-in: after the password, a 6-digit code (email or authenticator app)
  async function finishSignIn(r, username, pw, auth) {
    if (!r.vault) throw new Error('This login has no key yet. Ask the owner for a new invite.');
    if (r.needRecovery) {   // the password was reset: choose a new one. The books open again from the saved key copy; the recovery code is only asked when there are books and no copy (old logins).
      let k = null; try { k = (await post('/api/vault/reopen', {})).dek; } catch (x) { /* older server */ }
      if (k || r.noBooks) showNewPassword(username, auth, k); else showRecover(username, auth, r.vault); return;
    }
    let dek; try { dek = await V.unlockWithPassword(r.vault, pw); } catch (x) { throw new Error('Your books could not be unlocked with this password.'); }
    await V.keepKey(username, dek);
    if (!r.escrow) await keepCopy(dek);
    location.href = NEXT;
  }
  function show2fa(r, username, pw, auth) {
    mode = '2fa';
    let method = r.need2fa, ticket = r.ticket;
    const head = `<div class="brand"><div class="mark" aria-hidden="true"><span></span><span></span><span></span></div><div><div class="brand-name">${esc(APPNAME)}</div><div class="brand-co" style="color:var(--muted)">${esc(username)}</div></div></div><h1 style="font-size:19px">Two-step sign-in</h1>`;
    const codeForm = (msg) => {
      $('f').innerHTML = head + `<p class="muted small" style="margin:6px 0 0">${msg}</p>
        <label class="field">6-digit code<input type="text" id="tCode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456" style="font-family:var(--f-num);font-size:20px;letter-spacing:4px"></label>
        <label class="small" style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" class="check" id="tTrust" checked> Trust this device, so I am not asked for a code again (untick on a shared computer)</label>
        <p class="err" id="err" role="alert"></p>
        <button class="btn primary" id="go" type="submit">Verify and sign in</button>
        <p class="tip">${method === 'email' ? '<button class="link" type="button" id="tResend">Send a new code</button>' : r.canEmail ? '<button class="link" type="button" id="tResend">Email me a code instead</button>' : 'Lost your phone? Use "Forgot your password?" with your recovery code, or ask the owner to reset two-step sign-in.'}</p>`;
      $('tCode').focus();
      const rs = $('tResend'); if (rs) rs.onclick = async () => { $('err').textContent = ''; try { const x = await post('/api/login/2fa/email', { ticket }); method = 'email'; codeForm('We emailed a new 6-digit code to <b>' + esc(x.to) + '</b>. It works for 10 minutes.'); } catch (x) { $('err').textContent = x.message; } };
    };
    const emailForm = () => {
      $('f').innerHTML = head + `<p class="muted small" style="margin:6px 0 0">This Ledger Desk asks for a code from your email each time you sign in on a new device. Type your email address and we'll send you a code.</p>
        <label class="field">Your email<input type="email" id="tEmail" autocomplete="email" placeholder="you@gmail.com"></label>
        <p class="err" id="err" role="alert"></p><button class="btn primary" id="go" type="submit">Send me a code</button>`;
      $('tEmail').focus();
    };
    if (method === 'setup') emailForm();
    else codeForm(method === 'email' ? 'We emailed a 6-digit code to <b>' + esc(r.to) + '</b>. It works for 10 minutes. Check spam if you don\'t see it.' : 'Open your authenticator app (Google Authenticator, Microsoft Authenticator…) and type the 6-digit code for <b>Ledger Desk</b>.');
    $('f').onsubmit = async e => {
      e.preventDefault(); $('err').textContent = ''; const go = $('go'), label = go.textContent; go.disabled = true;
      try {
        if ($('tEmail')) { const x = await post('/api/login/2fa/email', { ticket, email: $('tEmail').value }); codeForm('We emailed a 6-digit code to <b>' + esc(x.to) + '</b>. It works for 10 minutes. Check spam if you don\'t see it.'); return; }
        go.textContent = 'Checking…';
        const r2 = await post('/api/login/2fa', { ticket, code: $('tCode').value, trust: $('tTrust').checked });
        go.textContent = 'Unlocking your books…';
        await finishSignIn(r2, username, pw, auth);
      } catch (x) { if ($('err')) $('err').textContent = x.message; if (/Sign in again/.test(x.message)) setTimeout(() => location.reload(), 2500); go.disabled = false; go.textContent = label; }
    };
  }

  $('f').addEventListener('submit', async e => {
    if (mode === 'recover' || mode === '2fa') return;
    e.preventDefault();
    $('err').textContent = ''; $('go').disabled = true;
    const label = $('go').textContent;
    try {
      const username = mode === 'login' ? await resolveName($('user').value) : $('user').value.trim().toLowerCase(), pw = $('pw').value;
      if (mode !== 'login') {
        if (pw !== $('pw2').value) throw new Error('The two passwords are not the same.');
        const bad = V.passwordProblem(pw); if (bad) throw new Error(bad);
        $('go').textContent = 'Making your key…';
        const nv = await V.newVault(pw), auth = await V.authFor(username, pw), recAuth = await V.recAuthFor(username, nv.recovery);
        if (mode === 'setup') await post('/api/setup', { setupCode: $('setupCode').value, name: $('name').value, username, auth, recAuth, vault: nv.vault });
        else await post('/api/invite/accept', { code, name: $('iName').value, username, auth, recAuth, vault: nv.vault });
        await V.keepKey(username, nv.dek);
        if (mode === 'invite' && $('iCo').value.trim()) try { sessionStorage.setItem('ld-newco', $('iCo').value.trim()); } catch (x) {}
        await keepCopy(nv.dek); showRecovery(nv.recovery, username, mode === 'setup' ? 'Your books are locked with your password.' : '');
        return;
      }
      $('go').textContent = 'Signing in…';
      const auth = await V.authFor(username, pw);
      const r = await post('/api/login', { username, auth });
      if (r.need2fa) { show2fa(r, username, pw, auth); return; }
      $('go').textContent = 'Unlocking your books…';
      await finishSignIn(r, username, pw, auth);
    } catch (err) { $('err').textContent = err.message; $('go').disabled = false; $('go').textContent = label; }
  });
})();
