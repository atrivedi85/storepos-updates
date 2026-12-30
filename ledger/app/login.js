(function () {
  'use strict';
  const $ = id => document.getElementById(id), V = window.LDVault;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let mode = 'login', linked = '';   // linked: the password just chosen with an e-mailed reset link
  // One "Trivedi account" sign-in for everything (Dec 21 2026, owner: it must not look like signing in to Ledger Desk). Its address is
  // trivedipos.com/signin (and /signup). The old Ledger Desk address /books/login still works: it serves this same card and the address bar is
  // changed to /signin. A plain /books/login (an old bookmark of Ledger Desk) still goes on to Ledger Desk; an e-mailed link with no return
  // address goes to My account. The old Windows Ledger Desk Server serves this page at /login and /invite.
  const SERVERPC = location.pathname === '/login' || location.pathname === '/invite';
  if (/^\/books\/login(\.html)?$/.test(location.pathname)) history.replaceState(null, '', '/signin' + (location.search || '?next=%2Fbooks%2F') + location.hash);
  const params = new URLSearchParams(location.search);
  // After signing in, go back to the page that sent the person here (only places on this website). With none: My account.
  const LOGINPATH = SERVERPC ? '/login' : '/signin';
  const DEFNEXT = SERVERPC ? '/' : '/account';
  const NEXT = (() => { const n = params.get('next') || ''; return /^\/(?!\/)[A-Za-z0-9_\-./?=&%]*$/.test(n) && !/^\/(books\/(login|invite)|sign(in|up))/.test(n) ? n : DEFNEXT; })();
  // The card always says Trivedi. A small line under it says which app opens next, when the person came from one.
  const TOAPP = [['books', 'Ledger Desk'], ['pdfstudio', 'PdfStudio'], ['hotel', 'Hotel Desk'], ['pos', 'Store POS'], ['draft', 'DraftStudio'], ['math', 'Kids Math'], ['ai', 'TrivediAI'], ['restaurant', 'Restaurant POS']]
    .reduce((found, [dir, name]) => found || (new RegExp('^/' + dir + '([/?]|$)').test(NEXT) ? name : ''), '');
  // Restaurant Desk (Dec 23 2026): /signup?app=restaurant, or "Create an account" pressed on the way to a /restaurant page. The owner then sees "Wants: Restaurant POS".
  const RESTAURANT = params.get('app') === 'restaurant' || TOAPP === 'Restaurant POS';
  if ($('toApp') && !TOAPP && RESTAURANT) { $('toApp').textContent = 'to open Restaurant POS'; $('toApp').hidden = false; }
  if ($('toApp') && TOAPP) { $('toApp').textContent = 'to open ' + TOAPP; $('toApp').hidden = false; }
  const code = location.pathname === '/books/invite' ? params.get('code') || '' : '';
  const post = (url, body) => fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-LD': '1' }, body: JSON.stringify(body) })
    .then(async r => { let d = {}; try { d = await r.json(); } catch (e) {} if (!r.ok) throw new Error(d.error || 'Could not reach the server'); return d; });
  // "Email or user name": the sign-in value is made with the user name, so an email is first turned into it
  // recName: after a sign-in name change the saved recovery code is still checked with the name it was made with
  const resolveFull = async id => { const t = String(id || '').trim().toLowerCase(); if (!t) return { username: t }; try { const r = await post('/api/login/resolve', { id: t }); return { username: r.username || t, recName: r.recName }; } catch (e) { return { username: t }; } };
  const resolveName = async id => (await resolveFull(id)).username;
  function newPassword(btn, sub) {
    $('title').textContent = 'Trivedi account'; $('toApp').hidden = true;
    $('pw2Row').hidden = false; $('tip').hidden = true; $('lockNote').hidden = false; $('go').textContent = btn; $('pw').autocomplete = 'new-password'; $('sub').textContent = sub;
    $('pw').parentElement.firstChild.textContent = 'Password (at least 10 characters; a few unrelated words is best)';
    $('user').placeholder = 'letters or numbers, e.g. raj'; $('user').parentElement.firstChild.textContent = 'User name';
  }
  if (!window.crypto || !crypto.subtle || !window.CompressionStream) {
    $('f').innerHTML = '<p class="err">This browser is too old to sign in. Use a current Microsoft Edge or Google Chrome, and open the https:// address (not http://).</p>';
    return;
  }
  // true on trivedipos.com: the recovery code is saved in its own step (keys.js) before someone's books go on. false on a Windows Ledger Desk Server, which shows it at sign-up.
  let KEYCOPY = !!(params.get('signup') === '1' || params.get('reset') || params.get('verify'));
  async function start() {
    if (params.get('reset') || params.get('verify') || params.get('signup') === '1') return;
    if (code) {
      try {
        const d = await post('/api/invite/check', { code });
        mode = 'invite'; $('invite').hidden = false; newPassword('Create my account', 'Invitation');
        if (d.name) { $('iName').value = d.name; $('invMsg').textContent = 'Hi ' + d.name + '! You were invited to use Ledger Desk. Other people who use Ledger Desk cannot see your companies unless you share them. The website keeps no copy of your key: when you first open Ledger Desk you save a recovery code.'; }
        $('invMsg').textContent += ' This invite works once and expires ' + new Date(d.expires).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) + '.';
        ($('iName').value ? $('iCo') : $('iName')).focus();
      } catch (e) { $('err').textContent = e.message; $('user').focus(); }
      return;
    }
    try {
      const d = await fetch('/api/setup-needed', { credentials: 'same-origin' }).then(r => r.json()); KEYCOPY = KEYCOPY || !!d.keyCopy;
      if (mode !== 'login') return;
      if (d.needed) { mode = 'setup'; $('setup').hidden = false; newPassword('Create my login', 'First-time setup'); $('name').focus(); }
      else if (location.pathname !== '/signup' && params.get('recover') === '1') (KEYCOPY ? showForgotEmail : showForgot)();
      else $('user').focus();
    } catch (e) { $('err').textContent = 'Could not reach the server. Check your internet connection.'; }
  }
  start();
  const HEAD = sub => `<div class="brand"><img class="tv-mark" src="/trivedi-icon.png" alt="" width="44" height="44"><div><div class="brand-name">Trivedi account</div><div class="brand-co">${esc(sub)}</div></div></div>`;
  const backLink = () => '<a href="' + LOGINPATH + (NEXT !== DEFNEXT ? '?next=' + encodeURIComponent(NEXT) : RESTAURANT ? '?app=restaurant' : '') + '">Back to sign in</a>';

  // ----- new account: email + password; the owner approves it -----
  function showSignup() {
    mode = 'recover';
    $('f').innerHTML = HEAD('Create your account') + `
      <h1 style="font-size:19px">Create your Trivedi account${RESTAURANT ? ' for Restaurant POS' : ''}</h1>
      <p class="muted small" style="margin:6px 0 0">${RESTAURANT ? 'With this account you download Restaurant Desk and connect your restaurant\'s PC. After you confirm your email, the owner approves your account and turns on Restaurant POS.' : 'One account for the Trivedi POS apps. After you confirm your email, the owner approves your account and turns on the apps you need.'}</p>
      <label class="field">Your name<input type="text" id="sName" autocomplete="name" maxlength="80"></label>
      <label class="field">Email (this is your sign-in name)<input type="email" id="sEmail" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="100"></label>
      <label class="field">Password (at least 10 characters; a few unrelated words is best)<input type="password" id="sPw" autocomplete="new-password"></label>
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
      const bad = V.newPasswordProblem(pw, email); if (bad) return err(bad);
      $('go').disabled = true; $('go').textContent = 'Making your account…';
      try {
        const nv = await V.newVault(pw);
        const r = await post('/api/signup', { name, email, auth: await V.authFor(email, pw), recAuth: await V.recAuthFor(email, nv.recovery), vault: nv.vault, friend: friend || undefined, wants: RESTAURANT && !friend ? 'rest' : undefined });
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
      <p class="tip"><button class="link" type="button" id="useCode">Use my recovery code instead</button><br>${backLink()}</p>`;
    $('useCode').onclick = showForgot;
    $('f').onsubmit = async e => {
      e.preventDefault(); $('err').textContent = ''; $('go').disabled = true;
      try {
        const r = await post('/api/forgot', { email: $('fEmail').value.trim(), next: NEXT !== DEFNEXT ? NEXT : undefined });
        if (r.mailOff) { $('err').textContent = 'Email isn\'t set up on this website yet. Use your recovery code instead.'; $('go').disabled = false; return; }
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
      <p class="muted small" style="margin:6px 0 0">Hi ${esc(info.name)}. ${info.dek ? 'Your books stay as they are.' : info.needsRecoveryCode ? 'Your books stay locked until you type your recovery code, which comes next. Have it ready.' : ''}</p>
      <label class="field">New password (at least 10 characters; a few unrelated words is best)<input type="password" id="rPw" autocomplete="new-password"></label>
      <label class="field">New password again<input type="password" id="rPw2" autocomplete="new-password"></label>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" id="go" type="submit">Save new password</button>`;
    const err = m => { $('err').textContent = m; $('go').disabled = false; $('go').textContent = 'Save new password'; };
    $('f').onsubmit = async e => {
      e.preventDefault(); $('err').textContent = '';
      const pw = $('rPw').value; if (pw !== $('rPw2').value) return err('The two passwords are not the same.');
      const bad = V.newPasswordProblem(pw, info.username); if (bad) return err(bad);
      $('go').disabled = true; $('go').textContent = 'Saving…';
      try {
        const username = info.username, auth = await V.authFor(username, pw);
        const body = { token, auth };
        if (info.dek) { const dek = await crypto.subtle.importKey('raw', Uint8Array.from(atob(info.dek), c => c.charCodeAt(0)), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']); body.vaultPw = await V.passwordWrap(dek, pw); }
        await post('/api/reset', body);
        $('go').textContent = 'Signing in…';
        const r = await post('/api/login', { username, auth });   // a normal sign-in, so two-step sign-in still applies
        if (r.need2fa) { show2fa(r, username, pw, auth); return; }
        linked = pw;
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
  // Dec 22 2026: on the website this only shows what comes next; the code is made and checked in keys.js before the person's books go on.
  function showRecovery(rec, username, note, after, title) {
    $('f').onsubmit = e => e.preventDefault();
    if (KEYCOPY) { if (after) { $('f').innerHTML = HEAD('Account made') + `<h1 style="font-size:19px">${title || 'Almost there'}</h1><p class="muted small" style="margin:6px 0 0">${after}</p><p class="tip">${backLink()}</p>`; return; } location.href = NEXT; return; }
    // below: the "Save your recovery code" screen of a Windows Ledger Desk Server (the website uses keys.js)
    $('f').innerHTML = `${HEAD(username)}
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
    $('f').innerHTML = `${HEAD(username)}
      <h1 style="font-size:19px">Choose a new password</h1>
      <p class="muted small" style="margin:6px 0 0">Your password was reset. Now choose your own password; you will use it from now on.</p>
      <label class="field">New password (at least 10 characters; a few unrelated words is best)<input type="password" id="rPw" autocomplete="new-password"></label>
      <label class="field">New password again<input type="password" id="rPw2" autocomplete="new-password"></label>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" id="go" type="submit">Save new password</button>`;
    const err = m => { $('err').textContent = m; $('go').disabled = false; $('go').textContent = 'Save new password'; };
    $('f').onsubmit = async e => {
      e.preventDefault(); $('err').textContent = '';
      const pw = $('rPw').value; if (pw !== $('rPw2').value) return err('The two passwords are not the same.'); const bad = V.newPasswordProblem(pw, username); if (bad) return err(bad);
      $('go').disabled = true; $('go').textContent = 'Saving…';
      try {
        if (keyCopy) {   // same books key, locked again with the new password
          const dek = await crypto.subtle.importKey('raw', Uint8Array.from(atob(keyCopy), c => c.charCodeAt(0)), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
          await post('/api/password', { old: tempAuth, auth: await V.authFor(username, pw), vaultPw: await V.passwordWrap(dek, pw) });
          await V.keepKey(username, dek); location.href = NEXT; return;
        }
        const nv = await V.newVault(pw);
        await post('/api/vault/restart', { old: tempAuth, auth: await V.authFor(username, pw), recAuth: await V.recAuthFor(username, nv.recovery), vault: nv.vault });
        await V.keepKey(username, nv.dek); location.href = NEXT;
      } catch (x) { err(x.message); }
    };
    $('rPw').focus();
  }

  // ----- after a password reset: unlock with the recovery code -----
  function showRecover(username, tempAuth, vault) {
    mode = 'recover';
    $('f').innerHTML = `${HEAD(username)}
      <h1 style="font-size:19px">Unlock your books</h1>
      <p class="muted small" style="margin:6px 0 0">Your password was reset. Your books are still locked: only your recovery code opens them.${linked ? '' : ' Then choose a new password.'}</p>
      <label class="field">Recovery code<input type="text" id="rCode" autocomplete="off" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" style="font-family:var(--f-num)"></label>
      <div id="rPws"${linked ? ' hidden' : ''}><label class="field">New password (at least 10 characters; a few unrelated words is best)<input type="password" id="rPw" autocomplete="new-password"></label>
      <label class="field">New password again<input type="password" id="rPw2" autocomplete="new-password"></label></div>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" id="go" type="submit">${linked ? 'Unlock my books' : 'Unlock and save new password'}</button>
      <p class="tip"><button class="link" type="button" id="lost">I lost my recovery code</button></p>`;
    if (linked) { $('rPw').value = linked; $('rPw2').value = linked; }
    const label = $('go').textContent, err = m => { $('err').textContent = m; $('go').disabled = false; $('go').textContent = label; };
    const pwOk = () => { const p = $('rPw').value; if (p !== $('rPw2').value) { err('The two passwords are not the same.'); return null; } const bad = V.newPasswordProblem(p, username); if (bad) { err(bad); return null; } return p; };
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
      showLost(username, tempAuth, vault, pw);
    };
    $('rCode').focus();
  }

  // ----- "I lost my recovery code": stop and make sure, because it gives empty books -----
  function showLost(username, tempAuth, vault, pw) {
    $('f').onsubmit = e => e.preventDefault();
    $('f').innerHTML = `${HEAD(username)}<h1 style="font-size:19px">Stop. Is your code really gone?</h1>
      <p class="muted small" style="margin:6px 0 0">Check your papers, your Downloads folder and your notes first. If you might still find it, go back: your books wait for you.</p>
      <p class="muted small" style="margin:10px 0 0">If you go on, you start with <b>empty books</b>. Your old books stay on the website, locked. You can bring them back later (Ledger Desk, Company &amp; Backup) only with the old recovery code or your old password.</p>
      <label class="field">To go on, type the word EMPTY<input type="text" id="lostWord" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" type="button" id="lostBack">Go back, I will look for it</button>
      <button class="btn" type="button" id="lostYes">Start with empty books</button>`;
    $('lostBack').onclick = () => showRecover(username, tempAuth, vault);
    $('lostYes').onclick = async () => {
      if ($('lostWord').value.trim().toUpperCase() !== 'EMPTY') { $('err').textContent = 'Type the word EMPTY to go on.'; return; }
      $('lostYes').disabled = true;
      try {
        const nv = await V.newVault(pw);
        await post('/api/vault/restart', { old: tempAuth, auth: await V.authFor(username, pw), recAuth: await V.recAuthFor(username, nv.recovery), vault: nv.vault });
        await V.keepKey(username, nv.dek);
        $('f').innerHTML = `${HEAD(username)}<h1 style="font-size:19px">Your old books are locked away</h1>
          <p class="muted small" style="margin:6px 0 0">They were not deleted. You start with empty books, with a new key. If you find your old recovery code, open them again in Ledger Desk, Company &amp; Backup.</p>
          <button class="btn primary" type="button" id="lostGo">Continue</button>`;
        $('lostGo').onclick = () => saveCode(username, pw, nv.vault, nv.dek);
      } catch (x) { $('err').textContent = x.message; $('lostYes').disabled = false; }
    };
    $('lostWord').focus();
  }

  // ----- save a recovery code (keys.js): the website keeps no copy of the books key -----
  async function saveCode(username, password, vault, dek) {
    mode = 'recover'; $('f').onsubmit = e => e.preventDefault(); $('f').innerHTML = HEAD(username) + '<div id="ldkHere"></div>';
    await window.LDKeys.step($('ldkHere'), { username, password, vault, dek, post, signOut: async () => { try { await post('/api/logout', {}); } catch (e) {} location.href = LOGINPATH; } });
    location.href = NEXT;
  }

  function showForgot() {
    mode = 'recover';
    const typed = $('user').value;
    const fromPdfStudio = NEXT === '/pdfstudio/app/';
    const signInUrl = fromPdfStudio ? NEXT : LOGINPATH + '?next=' + encodeURIComponent(NEXT);
    $('f').innerHTML = `${HEAD('Forgot your password')}
      <h1 style="font-size:19px">Reset with your recovery code</h1>
      <p class="muted small" style="margin:6px 0 0">Type the recovery code you saved when you made your account, then choose a new password. Your books stay exactly as they are.</p>
      <label class="field">Email or user name<input type="text" id="fUser" autocomplete="username" autocapitalize="off" spellcheck="false" value="${esc(typed)}"></label>
      <label class="field">Recovery code<input type="text" id="rCode" autocomplete="off" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" style="font-family:var(--f-num)"></label>
      <label class="field">New password (at least 10 characters; a few unrelated words is best)<input type="password" id="rPw" autocomplete="new-password"></label>
      <label class="field">New password again<input type="password" id="rPw2" autocomplete="new-password"></label>
      <p class="err" id="err" role="alert"></p>
      <button class="btn primary" id="go" type="submit">Save new password</button>
      <p class="tip">Lost the recovery code too? Use "Forgot your password?" to get your account back by e-mail. Your old books stay locked without the code.<br>${KEYCOPY ? '<button class="link" type="button" id="useMail">E-mail me a reset link</button><br>' : ''}<a href="${signInUrl}">${fromPdfStudio ? 'Back to PdfStudio sign-in' : 'Back to sign in'}</a></p>`;
    const err = m => { $('err').textContent = m; $('go').disabled = false; $('go').textContent = 'Save new password'; };
    $('f').onsubmit = async e => {
      e.preventDefault(); $('err').textContent = '';
      const { username, recName } = await resolveFull($('fUser').value), pw = $('rPw').value;
      if (pw !== $('rPw2').value) return err('The two passwords are not the same.');
      const bad = V.newPasswordProblem(pw, username); if (bad) return err(bad);
      $('go').disabled = true; $('go').textContent = 'Checking…';
      try {
        const recAuth = await V.recAuthFor(recName || username, $('rCode').value);
        const r = await post('/api/recover/check', { username, recAuth });
        const dek = await V.unlockWithRecovery({ rec: r.rec }, $('rCode').value);
        await post('/api/recover', { username, recAuth, auth: await V.authFor(username, pw), vaultPw: await V.passwordWrap(dek, pw) });
        await V.keepKey(username, dek); location.href = NEXT;
      } catch (x) { err(x.message === 'wrong' ? 'That recovery code isn\'t right.' : x.message); }
    };
    if ($('useMail')) $('useMail').onclick = showForgotEmail;
    ($('fUser').value ? $('rCode') : $('fUser')).focus();
  }
  if ($('forgot')) $('forgot').onclick = showForgotEmail;

  // Two-step sign-in: after the password, a 6-digit code (email or authenticator app)
  async function finishSignIn(r, username, pw, auth) {
    if (!r.vault) throw new Error('This login has no key yet. Ask the owner for a new invite.');
    if (r.needRecovery) {   // the password was reset. Books need the recovery code; only someone who has not saved one yet still gets them back from the old key copy.
      let k = null; try { k = (await post('/api/vault/reopen', {})).dek; } catch (x) { /* older server */ }
      if (k || r.noBooks) showNewPassword(username, auth, k); else showRecover(username, auth, r.vault); return;
    }
    let dek; try { dek = await V.unlockWithPassword(r.vault, pw); } catch (x) { throw new Error('Your books could not be unlocked with this password.'); }
    await V.keepKey(username, dek);
    if (!SERVERPC && V.upgradeWrap) await V.upgradeWrap(post, username, pw, r.vault, dek);   // an older, weaker password lock is remade (vault.js)
    // Asked here when Ledger Desk opens next, or when the website holds no copy of this key (then a forgotten password would lose the
    // books, so it cannot wait). Somebody signing in for Hotel Desk or another app is not stopped; Ledger Desk asks when it opens.
    if (r.needsCode && !SERVERPC && (!r.escrow || /^\/books([\/?]|$)/.test(NEXT))) return saveCode(username, pw, r.vault, dek);
    location.href = NEXT;
  }
  function show2fa(r, username, pw, auth) {
    mode = '2fa';
    let method = r.need2fa, ticket = r.ticket;
    const head = `${HEAD(username)}<h1 style="font-size:19px">Two-step sign-in</h1>`;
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
      $('f').innerHTML = head + `<p class="muted small" style="margin:6px 0 0">Your account asks for a code from your email each time you sign in on a new device. Type your email address and we'll send you a code.</p>
        <label class="field">Your email<input type="email" id="tEmail" autocomplete="email" placeholder="you@gmail.com"></label>
        <p class="err" id="err" role="alert"></p><button class="btn primary" id="go" type="submit">Send me a code</button>`;
      $('tEmail').focus();
    };
    if (method === 'setup') emailForm();
    else codeForm(method === 'email' ? 'We emailed a 6-digit code to <b>' + esc(r.to) + '</b>. It works for 10 minutes. Check spam if you don\'t see it.' : 'Open your authenticator app (Google Authenticator, Microsoft Authenticator…) and type the 6-digit code for <b>Trivedi</b> (older set-ups show it as Ledger Desk).');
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
        const bad = V.newPasswordProblem(pw, username); if (bad) throw new Error(bad);
        $('go').textContent = 'Making your key…';
        const nv = await V.newVault(pw), auth = await V.authFor(username, pw), recAuth = await V.recAuthFor(username, nv.recovery);
        if (mode === 'setup') await post('/api/setup', { setupCode: $('setupCode').value, name: $('name').value, username, auth, recAuth, vault: nv.vault });
        else await post('/api/invite/accept', { code, name: $('iName').value, username, auth, recAuth, vault: nv.vault });
        await V.keepKey(username, nv.dek);
        if (mode === 'invite' && $('iCo').value.trim()) try { sessionStorage.setItem('ld-newco', $('iCo').value.trim()); } catch (x) {}
        showRecovery(nv.recovery, username, mode === 'setup' ? 'Your books are locked with your password.' : '');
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
