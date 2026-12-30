/* Ledger Desk Server: who is signed in, passwords, the owner's Logins screen, and moving books in from the desktop app. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer;
  if (!L || !SV) return;
  const { esc, toast, modal, closeModal, views, acts, afterRender } = L;
  const me = SV.me;
  if (window.LDKeys) window.LDKeys.css();
  const $ = s => document.querySelector(s);

  SV.onConflict(() => setTimeout(() => toast('These books were changed somewhere else (another window or PC), so your last change was not saved. The newest copy is shown now. Please make your change again.'), 80));

  // ----- sidebar: who is signed in -----
  const foot = $('.side-foot');
  foot.innerHTML = '';
  const who = document.createElement('div');
  who.className = 'who';
  who.innerHTML = `<div>Signed in as <b>${esc(me.name)}</b>${me.admin ? ' (owner)' : ''}</div>
    <div class="who-links"><button class="link" id="wPw">Change password</button><button class="link" id="wRec"${me.web && !me.ownKey ? ' hidden' : ''}>New recovery code</button><button class="link" id="w2fa">Two-step sign-in</button><button class="link" id="wOut">Sign out</button></div>`;
  foot.appendChild(who);
  $('#wOut').onclick = async () => { await SV.flushed(); window.LDVault.forgetKeys(); try { localStorage.removeItem('ld-snap'); } catch (e) {} try { await SV.post('/api/logout', {}); } catch (e) {} location.href = '/signin?next=%2Fbooks%2F'; };
  $('#wPw').onclick = () => pwModal(false);
  // ----- two-step sign-in (code from email or an authenticator app after the password) -----
  $('#w2fa').onclick = () => tfaModal();
  async function tfaModal() {
    let st; try { st = await SV.api('/api/me/2fa'); } catch (e) { toast(e.message); return; }
    const status = st.method === 'app' ? '✓ On: code from an <b>authenticator app</b>.' : st.method === 'email' ? '✓ On: code emailed to <b>' + esc(st.email) + '</b>.' : st.required ? 'The owner requires it. You\'ll set it up by email at your next sign-in, or set it up now.' : 'Off. Signing in only needs your password.';
    modal(`<h2>Two-step sign-in</h2>
      <p class="muted small" style="margin-top:0">After your password, Ledger Desk asks for a 6-digit code, so a stolen password alone can't get in. On a device you trust you are not asked for the code again while you keep using it.</p>
      <p>${status}${st.trusted ? ' <span class="small muted">(' + st.trusted + ' trusted device' + (st.trusted === 1 ? '' : 's') + ')</span>' : ''}</p>
      <div id="tfaBody"><div class="toolbar" style="margin:0;flex-wrap:wrap">
        <button class="btn${st.method === 'email' ? '' : ' primary'}" id="tEmailBtn"${st.canEmail ? '' : ' disabled title="The owner hasn\'t set up email sending (Logins › Email for invites)"'}>Use email codes</button>
        <button class="btn${st.method === 'app' ? '' : ' primary'}" id="tAppBtn">Use an authenticator app</button>
        ${st.trusted ? '<button class="btn" id="tForget">Forget trusted devices</button>' : ''}
        ${st.method && !st.required ? '<button class="btn danger" id="tOff">Turn off</button>' : ''}</div></div>
      <p class="small" id="tErr" style="color:var(--neg)"></p>
      <div class="actions"><button class="btn" id="tClose">Close</button></div>`, card => {
      const err = m => { card.querySelector('#tErr').textContent = m || ''; };
      card.querySelector('#tClose').onclick = closeModal;
      const off = card.querySelector('#tOff'); if (off) off.onclick = async () => { try { await SV.post('/api/me/2fa', { action: 'off' }); closeModal(); toast('Two-step sign-in is off'); } catch (e) { err(e.message); } };
      const fg = card.querySelector('#tForget'); if (fg) fg.onclick = async () => { try { await SV.post('/api/me/2fa', { action: 'forget' }); closeModal(); toast('Every device will ask for a code next time'); } catch (e) { err(e.message); } };
      const confirmStep = (html, action, done) => {
        card.querySelector('#tfaBody').innerHTML = html + `<label class="field" style="margin-top:8px">6-digit code<input type="text" id="tC" inputmode="numeric" maxlength="7" style="font-family:var(--f-num);font-size:18px;letter-spacing:3px;width:160px"></label><button class="btn primary" id="tOk" style="margin-top:8px">Turn on</button>`;
        card.querySelector('#tC').focus();
        card.querySelector('#tOk').onclick = async () => { err(); try { await SV.post('/api/me/2fa', { action, code: card.querySelector('#tC').value }); closeModal(); toast(done); } catch (e) { err(e.message); } };
      };
      card.querySelector('#tEmailBtn').onclick = () => {
        card.querySelector('#tfaBody').innerHTML = `<label class="field">Your email<input type="email" id="tE" value="${esc(st.email || '')}" placeholder="you@gmail.com"></label><button class="btn primary" id="tSend" style="margin-top:8px">Send me a code</button>`;
        card.querySelector('#tSend').onclick = async () => { err(); const email = card.querySelector('#tE').value; try { await SV.post('/api/me/2fa', { action: 'email-send', email }); confirmStep('<p class="small">We emailed a code to <b>' + esc(email) + '</b>. Type it here to turn on email codes.</p>', 'email-confirm', 'Two-step sign-in is on: codes go to ' + email); } catch (e) { err(e.message); } };
      };
      card.querySelector('#tAppBtn').onclick = async () => {
        err(); let r; try { r = await SV.post('/api/me/2fa', { action: 'app-start' }); } catch (e) { err(e.message); return; }
        const key = r.secret.replace(/(.{4})/g, '$1 ').trim();
        confirmStep(`<ol class="small" style="padding-left:18px;line-height:1.6;margin:0"><li>On your phone, install <b>Google Authenticator</b> or <b>Microsoft Authenticator</b>.</li>
          <li>Tap <b>+</b> › <b>Enter a setup key</b>. Account: <b>Trivedi</b>. Key:<div style="font-family:var(--f-num);font-size:15px;background:var(--panel-2);padding:6px 8px;border-radius:6px;margin:4px 0;user-select:all">${esc(key)}</div>Type: time based. (On this phone? <a href="${esc(r.uri)}">tap here to add it</a>.)</li>
          <li>Type the 6-digit code the app shows.</li></ol>`, 'app-confirm', 'Two-step sign-in is on with your authenticator app');
      };
    });
  }
  $('#wRec').onclick = () => {
    if (me.web) {   // same step as the first time: the old code works until the new one is typed back
      modal('<div id="ldkHere"></div>', card => { card.classList.add('ldk-dark'); const done = () => { card.classList.remove('ldk-dark'); closeModal(); }; window.LDKeys.step(card.querySelector('#ldkHere'), { username: me.username, vault: me.vault, dek: SV.dek, post: SV.post, replace: true, cancel: done }).then(done, () => card.classList.remove('ldk-dark')); });
      return;
    }
    modal(`<h2>Make a new recovery code</h2>
      <p class="muted small" style="margin-top:0">Lost your recovery code? As long as you know your password, you can make a new one. Your old code stops working.</p>
      <label class="field">Your password<input type="password" id="nrPw" autocomplete="current-password"></label><p class="small" id="nrErr" style="color:var(--neg)"></p>
      <div class="actions"><button class="btn" id="nrCancel">Cancel</button><button class="btn primary" id="nrGo">Make new code</button></div>`, card => {
      card.querySelector('#nrCancel').onclick = closeModal;
      card.querySelector('#nrGo').onclick = async () => {
        const V = window.LDVault, b = card.querySelector('#nrGo'); b.disabled = true; b.textContent = 'Making…';
        try {
          const auth = await V.authFor(me.username, card.querySelector('#nrPw').value);
          const nr = await V.newRecovery(SV.dek);
          await SV.post('/api/recovery/new', { auth, recAuth: await V.recAuthFor(me.username, nr.recovery), vaultRec: nr.rec });
          const m = V.recoveryMail(me.username, nr.recovery);
          modal(`<h2>Your new recovery code</h2><p class="muted small" style="margin-top:0">Save it now. It won't be shown again, and your old code no longer works.</p>
            <div style="font:600 19px/1.4 var(--f-num);letter-spacing:.04em;background:var(--panel-2);border:1px dashed var(--muted);border-radius:8px;padding:12px;text-align:center;margin:10px 0;user-select:all">${esc(nr.recovery)}</div>
            <p class="small" style="margin:10px 0 6px"><b>Email it to yourself</b> (opens your own email; the server never sees it):</p>
            <div class="toolbar"><a class="btn" target="_blank" rel="noopener" href="${esc(m.gmail)}" style="text-decoration:none;color:inherit">Gmail</a><a class="btn" target="_blank" rel="noopener" href="${esc(m.outlook)}" style="text-decoration:none;color:inherit">Outlook</a><a class="btn" href="${esc(m.mailto)}" style="text-decoration:none;color:inherit">Mail app</a><button class="btn" id="nrCopy">Copy</button></div>
            <div class="actions"><button class="btn primary" id="nrDone">I saved it</button></div>`, c => {
            c.querySelector('#nrCopy').onclick = () => navigator.clipboard.writeText(nr.recovery).then(() => toast('Copied'));
            c.querySelector('#nrDone').onclick = closeModal;
          });
        } catch (e) { card.querySelector('#nrErr').textContent = e.message; b.disabled = false; b.textContent = 'Make new code'; }
      };
    });
  };

  if (me.admin) {
    const nav = $('#nav');
    const b = document.createElement('button'); b.dataset.view = 'users'; b.textContent = 'Logins'; nav.appendChild(b);
  }

  function pwModal(forced) {
    modal(`<h2>${forced ? 'Choose your own password' : 'Change password'}</h2>
      ${forced ? '<p class="muted small" style="margin-top:0">You signed in with a temporary password from the owner. Pick one only you know.</p>' : ''}
      <div class="grid" style="gap:12px">
        <label class="field">Current password<input type="password" id="pOld" autocomplete="current-password"></label>
        <label class="field">New password (at least 10 characters; a few unrelated words is best)<input type="password" id="pNew" autocomplete="new-password"></label>
        <label class="field">New password again<input type="password" id="pNew2" autocomplete="new-password"></label>
      </div><p class="small" id="pErr" style="color:var(--neg)"></p>
      <div class="actions"><button class="btn" id="pCancel">${forced ? 'Later' : 'Cancel'}</button><button class="btn primary" id="pSave">Save password</button></div>`, card => {
      card.querySelector('#pCancel').onclick = closeModal;
      card.querySelector('#pSave').onclick = async () => {
        const V = window.LDVault, o = card.querySelector('#pOld').value, n = card.querySelector('#pNew').value, er = card.querySelector('#pErr');
        if (n !== card.querySelector('#pNew2').value) { er.textContent = 'The two new passwords are not the same.'; return; }
        const bad = V.newPasswordProblem(n, me.username); if (bad) { er.textContent = bad; return; }
        const b = card.querySelector('#pSave'); b.disabled = true; b.textContent = 'Saving…';
        try {
          await SV.post('/api/password', { old: await V.authFor(me.username, o), auth: await V.authFor(me.username, n), vaultPw: await V.passwordWrap(SV.dek, n) });
          closeModal(); toast('Password changed. Your books are now locked with the new password. Other signed-in windows were signed out.');
        } catch (e) { er.textContent = e.message; b.disabled = false; b.textContent = 'Save password'; }
      };
    });
  }
  if (me.mustChange) setTimeout(() => pwModal(true), 300);

  // ----- old user name (e.g. "raj"): offer to sign in with the email from now on -----
  function moveModal() {
    const V = window.LDVault;
    modal(`<h2>Sign in with your email</h2>
      <p class="muted small" style="margin-top:0">Trivedi POS now uses your email as your sign-in name for every app. Your books, companies, stores and files stay exactly as they are. Afterwards you save a <b>new recovery code</b>. The one you have now keeps working until you do.</p><p class="muted small">Store POS tablets, the store PC's account link and the online back office may ask you to sign in or link again, this time with your email.</p>
      <div class="grid" style="gap:12px">
        <label class="field">Your email<input type="email" id="mvEmail" autocomplete="email" value="${esc(me.email || '')}"></label>
        <label class="field" id="mvCodeRow" hidden>6-digit code we emailed you<input type="text" id="mvCode" inputmode="numeric" maxlength="7" autocomplete="one-time-code"></label>
        <label class="field">Your password<input type="password" id="mvPw" autocomplete="current-password"></label>
      </div><p class="small" id="mvErr" style="color:var(--neg)"></p>
      <div class="actions"><button class="btn" id="mvLater">Later</button><button class="btn primary" id="mvGo">Use my email</button></div>`, card => {
      const q = s => card.querySelector(s), er = m => { q('#mvErr').textContent = m || ''; };
      q('#mvLater').onclick = () => closeModal();
      q('#mvGo').onclick = async () => {
        er(); const email = q('#mvEmail').value.trim().toLowerCase(), pw = q('#mvPw').value, btn = q('#mvGo');
        if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email)) return er('Type your full email address.');
        if (email !== String(me.email || '').toLowerCase() && q('#mvCodeRow').hidden) {
          btn.disabled = true;
          try { await SV.post('/api/me/rename/code', { email }); q('#mvCodeRow').hidden = false; q('#mvEmail').readOnly = true; er(''); toast('We emailed a code to ' + email); q('#mvCode').focus(); } catch (e) { er(e.message); }
          btn.disabled = false; return;
        }
        if (!pw) return er('Type your password.');
        btn.disabled = true; btn.textContent = 'Moving…';
        try {
          // the saved recovery code keeps working until a new one is saved (the step comes after the reload, keys.js)
          await SV.post('/api/me/rename', { email, code: q('#mvCode').value, auth: await V.authFor(me.username, pw), newAuth: await V.authFor(email, pw) });
          await V.keepKey(email, SV.dek);
          modal(`<h2>Done: you now sign in with ${esc(email)}</h2>
            <p class="small" style="margin-top:0">Use this e-mail and the same password from now on, for every Trivedi app.</p>
            <div class="actions"><button class="btn primary" id="mvOk">OK</button></div>`, c2 => {
            c2.querySelector('#mvOk').onclick = () => location.reload();
          });
        } catch (e) { er(e.message); btn.disabled = false; btn.textContent = 'Use my email'; }
      };
      (q('#mvEmail').value ? q('#mvPw') : q('#mvEmail')).focus();
    });
  }
  let moveLater = false; try { moveLater = !!sessionStorage.getItem('ld-move-later'); } catch (e) {}
  if (!String(me.username).includes('@') && !me.mustChange && !moveLater) {   // a small notice above the page (not a pop-up: it never blocks the screen)
    const m0 = document.getElementById('main');
    if (m0 && !document.getElementById('mvBar')) {
      const bar = document.createElement('div'); bar.id = 'mvBar'; bar.className = 'notice'; bar.style.cssText = 'margin:12px 16px 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap';
      bar.innerHTML = '<span style="flex:1;min-width:220px"><b>Sign in with your email.</b> Trivedi POS now uses your email as your sign-in name for every app.</span><button class="btn sm primary" type="button" id="mvOpen">Use my email</button><button class="btn sm" type="button" id="mvHide">Not now</button>';
      m0.parentNode.insertBefore(bar, m0);
      bar.querySelector('#mvOpen').onclick = moveModal;
      bar.querySelector('#mvHide').onclick = () => { try { sessionStorage.setItem('ld-move-later', '1'); } catch (e) {} bar.remove(); };
    }
  }

  // ----- owner: Logins screen -----
  const US = { list: null, err: '', inv: null, pick: {}, waiting: 0, others: 0 };
  async function loadUsers() {
    try { const d = await SV.api('/api/admin/users'); US.list = d.users; US.waiting = d.waitingForCode || 0; US.others = d.otherCopies || 0; US.inv = await SV.api('/api/admin/invites'); US.err = ''; } catch (e) { US.err = e.message; }
    US.at = Date.now();
    if (L.view === 'users' && !document.querySelector('#main input:focus')) L.render();
  }
  const fmtWhen = s => s ? new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never';
  const fmtDay = s => new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const isLocal = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const baseUrl = () => location.origin + '/books';
  const INV_LABEL = { waiting: 'Waiting', used: 'Used', expired: 'Expired', cancelled: 'Cancelled' };

  const APP_NAMES = [['books', 'Ledger Desk'], ['pos', 'Store POS back office'], ['pdf', 'PdfStudio'], ['draft', 'DraftStudio'], ['math', 'Kids Math'], ['hotel', 'Hotel Desk'], ['ai', 'TrivediAI'], ['aimedia', 'Pictures, video and ads']];
  const appBoxes = (u, act) => APP_NAMES.map(([k, n]) => `<label class="small" style="margin-right:10px;white-space:nowrap"><input type="checkbox" class="check" data-app="${k}"${act ? ' data-act="' + act + '"' : ''} ${(US.pick[u.username] && k in US.pick[u.username] ? US.pick[u.username][k] : u.apps && u.apps[k]) ? 'checked' : ''}> ${n}</label>`).join('');
  views.users = () => {
    if (!US.busy && Date.now() - (US.at || 0) > 4000) { US.busy = true; US.at = Date.now(); loadUsers().finally(() => { US.busy = false; }); }
    const inv = US.inv || { invites: [] }, base = baseUrl();
    return `<div class="page-head"><div><h1>Logins</h1><p class="sub">Anyone can sign up at the sign-in page with their email. You approve or deny each sign-up and choose which apps they can use. Each person sees their own companies and the ones shared with them. The same list is also on <a href="/account#people">trivedipos.com/account</a> (People and logins), without unlocking your books.</p></div>
      <button class="btn primary" data-act="uInvite">Invite someone</button></div>
      <div class="notice" style="background:var(--accent-soft)">🔒 Everyone's books are locked with their own key, made from their password in their own browser. ${me.web ? 'The website takes no copies of those keys. Someone who has not saved a recovery code yet still has an old copy on the website, and until they save one, whoever runs the website is technically able to open their books.' : ''}</div>
      ${US.err ? '<div class="notice">' + esc(US.err) + '</div>' : ''}
      ${SV.me.web && US.waiting ? '<div class="notice ldk-dk" id="codeCount"><b>' + US.waiting + (US.waiting === 1 ? ' person has' : ' people have') + ' not saved a recovery code yet.</b> Until they do, the website still keeps the old copy of their key.</div>' : ''}
      ${SV.me.web && US.others ? '<div class="notice ldk-dk" id="otherCopies">' + (US.others === 1 ? '1 person without books also still has an old copy' : US.others + ' people without books also still have an old copy') + ' of their key on the website. They are not asked for a code, so it stays. It can open the keys of stores they belong to.</div>' : ''}
      ${(US.list || []).some(u => u.pending) ? `<div class="panel" style="padding:0;margin-bottom:16px;border:2px solid var(--accent)"><div style="padding:16px 16px 4px"><h2 style="margin:0">Waiting for your approval</h2><p class="small muted" style="margin:4px 0 0">Tick the apps this person may use, then Approve. They get an email when you approve them.</p></div>
        <div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Signed up</th><th>Apps</th><th></th></tr></thead><tbody>
        ${US.list.filter(u => u.pending).map(u => `<tr data-user="${esc(u.username)}"><td>${esc(u.name)}</td><td class="small">${esc(u.email)}<div class="small ${u.emailVerified ? '' : 'muted'}">${u.emailVerified ? '✓ email confirmed' : 'email not confirmed yet'}</div></td><td class="small">${esc(fmtDay(u.created))}</td>
          <td>${appBoxes(u, 'uPick')}</td><td style="text-align:right;white-space:nowrap"><button class="btn sm primary" data-act="uApprove">Approve</button> <button class="btn sm danger" data-act="uDeny">Deny</button></td></tr>`).join('')}
        </tbody></table></div></div>` : ''}
      <div class="panel" style="padding:0"><div class="table-wrap"><table><thead><tr><th>Name</th><th>Sign-in name</th><th class="num">Companies</th><th>Last sign-in</th><th></th></tr></thead><tbody>
      ${(US.list || []).filter(u => !u.pending).map(u => `<tr data-user="${esc(u.username)}"><td>${esc(u.name)}${u.admin ? ' <span class="chip cc">owner</span>' : ''}${u.disabled ? ' <span class="chip">turned off</span>' : ''}${u.mustChange ? ' <span class="chip">password was reset</span>' : ''}</td>
        <td class="num" style="text-align:left">${esc(u.username)}${u.email ? '<div class="small muted">' + esc(u.email) + '</div>' : ''}</td><td class="num">${u.companies}</td><td class="small">${esc(fmtWhen(u.lastLogin))}</td>
        <td style="text-align:right;white-space:nowrap">${u.admin ? '<span class="small muted" style="margin-right:8px">All apps</span>' : '<div style="margin-bottom:6px">' + appBoxes(u, 'uApp') + '</div>'}${u.tfa ? '<button class="btn sm" data-act="u2faReset" title="For someone who lost their phone or email access">Reset two-step</button> ' : ''}${u.username === me.username ? '<button class="btn sm" data-act="uReset">Change password</button>' : '<button class="btn sm" data-act="uReset">' + (me.web ? 'Send a reset link' : 'Reset password') + '</button>'}${u.admin ? '' : ` <button class="btn sm${u.disabled ? '' : ' danger'}" data-act="uToggle">${u.disabled ? 'Turn on' : 'Turn off'}</button> <button class="btn sm danger" data-act="uDelete" title="Delete this login for good">Delete</button>`}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Loading…</td></tr>'}
      </tbody></table></div></div>

      <div class="panel" style="margin-top:16px;padding:0"><div style="padding:16px 16px 4px"><h2 style="margin:0">Invites</h2><p class="small muted" style="margin:4px 0 0">Each invite link works once, for one person, and stops working when it expires or you cancel it.</p></div>
      ${inv.invites.length ? `<div class="table-wrap"><table><thead><tr><th>For</th><th>Made</th><th>Expires</th><th>Status</th><th></th></tr></thead><tbody>
      ${inv.invites.map(i => `<tr data-inv="${esc(i.id)}"><td>${esc(i.name || '(no name)')}${i.sentTo ? '<div class="memo">emailed to ' + esc(i.sentTo) + '</div>' : ''}</td><td class="small">${esc(fmtDay(i.created))}</td><td class="small">${esc(fmtDay(i.expires))}</td>
        <td>${i.status === 'used' ? '<span class="chip cc">Used by ' + esc(i.usedBy) + '</span>' : '<span class="chip">' + INV_LABEL[i.status] + '</span>'}</td>
        <td style="text-align:right">${i.status === 'waiting' ? '<button class="btn sm danger" data-act="uInvCancel">Cancel</button>' : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted small" style="padding:0 16px 16px">No invites yet. Click <b>Invite someone</b>.</p>'}</div>

      <div class="panel" style="margin-top:16px"><h2>Email for invites, sign-ups and password resets</h2>
        ${inv.mailFrom ? `<p style="margin:0 0 10px">✓ Invites are emailed from <b>${esc(inv.mailFrom)}</b>.</p><div class="toolbar" style="margin:0"><button class="btn" data-act="mailSetup">Change</button><button class="btn danger" data-act="mailOff">Turn off</button></div>`
          : `<p class="muted small" style="margin-top:0">Let Ledger Desk send invite emails for you. Use your Gmail with a Google <b>app password</b>: a separate 16-letter password just for Ledger Desk, which you can cancel any time. Your normal Gmail password won't work and isn't needed.</p><button class="btn primary" data-act="mailSetup">Set up email</button>`}
      </div>
      <div class="panel" style="margin-top:16px"><h2>Invite settings</h2>
        <div class="grid" style="gap:12px;max-width:640px">
          <label class="small" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="s2fa"${inv.require2fa ? ' checked' : ''}> Require two-step sign-in for everyone (a 6-digit code by email or an authenticator app after the password). Recommended.</label>
          <div><button class="btn" data-act="uSaveSet">Save settings</button></div></div>
        <p class="small muted" style="margin:12px 0 0">"Turn off" stops a login from signing in but keeps their books. "Delete" removes a login for good; it only works for someone who owns no books or store. Books are stored locked. For someone who has saved a recovery code, the server holds nothing that unlocks them.</p></div>`;
  };
  acts.mailOff = async () => {
    if (!(await L.confirmBox('Stop sending invite emails?', 'Ledger Desk forgets the email account and app password. You can still make invite links and send them yourself.', 'Turn off', true))) return;
    try { await SV.post('/api/admin/mail', { off: true }); toast('Email sending turned off'); US.at = 0; loadUsers(); } catch (e) { toast(e.message); }
  };
  acts.mailSetup = () => mailSetup();
  function mailSetup(onReturn) {
    modal(`<h2>Email for invites, sign-ups and password resets</h2>
      <ol class="steps" style="margin-top:0">
        <li>Open <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">myaccount.google.com/apppasswords</a> and sign in to your Google account. (It needs 2-Step Verification turned on. Google shows how if it isn't.)</li>
        <li>Type a name like <b>Ledger Desk</b> and click <b>Create</b>. Google shows a 16-letter password.</li>
        <li>Paste it below. Ledger Desk sends you a test email to check it works.</li></ol>
      <div class="grid" style="gap:12px;margin-top:10px">
        <label class="field">Your Gmail address<input type="email" id="mUser" value="${esc((US.inv && US.inv.mailFrom) || '')}" placeholder="you@gmail.com" autocomplete="off"></label>
        <label class="field">App password (16 letters)<input type="password" id="mPass" autocomplete="new-password" placeholder="abcd efgh ijkl mnop"></label>
        <details><summary class="small">Not Gmail?</summary><div class="form-row" style="margin-top:8px"><label class="field">Outgoing (SMTP) server<input type="text" id="mHost" placeholder="smtp.example.com"></label><label class="field">Port<input type="number" id="mPort" value="465" style="width:90px"></label></div><p class="small muted">Port 465 (SSL) or 587 (STARTTLS). Use the app password your email service gives for "other apps".</p></details>
      </div>
      <p class="small muted">Ledger Desk stores the app password on its server to send invites and sign-in codes. You can cancel it any time in your Google account.</p>
      <p class="small" id="mErr" style="color:var(--neg)"></p>
      <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mSave">Save and send a test email</button></div>`, card => {
      card.querySelector('#mCancel').onclick = onReturn || closeModal;
      card.querySelector('#mSave').onclick = async () => {
        const b = card.querySelector('#mSave'); b.disabled = true; b.textContent = 'Sending test…'; card.querySelector('#mErr').textContent = '';
        try {
          await SV.post('/api/admin/mail', { email: card.querySelector('#mUser').value, password: card.querySelector('#mPass').value, host: card.querySelector('#mHost').value.trim() || undefined, port: card.querySelector('#mHost').value.trim() ? card.querySelector('#mPort').value : undefined });
          US.inv = { ...US.inv, mailFrom: card.querySelector('#mUser').value.trim() };
          if (onReturn) onReturn(); else closeModal();
          toast('Your email server accepted the test message.'); US.at = 0; loadUsers();
        } catch (e) { card.querySelector('#mErr').textContent = e.message; b.disabled = false; b.textContent = 'Save and send a test email'; }
      };
    });
  }
  acts.u2faReset = async b => {
    const name = b.closest('tr').dataset.user;
    if (!(await L.confirmBox('Reset two-step sign-in for ' + name + '?', 'They can sign in with just their password once, then set up two-step again (by email if you require it).' + (me.web && name !== me.username ? ' They get an e-mail about it now, and their books stay locked until they confirm with their password.' : ''), 'Reset', true))) return;
    try { await SV.post('/api/admin/2fa-reset', { username: name }); toast('Two-step sign-in reset for ' + name); loadUsers(); } catch (e) { toast(e.message); }
  };
  acts.uSaveSet = async () => {
    try { await SV.post('/api/admin/settings', { require2fa: $('#s2fa').checked }); toast('Settings saved'); loadUsers(); } catch (e) { toast(e.message); }
  };
  acts.uInvCancel = async b => {
    if (!(await L.confirmBox('Cancel this invite?', 'The link will stop working. Accounts already made are not affected.', 'Cancel invite', true))) return;
    try { await SV.post('/api/admin/invite/cancel', { id: b.closest('tr').dataset.inv }); toast('Invite cancelled'); loadUsers(); } catch (e) { toast(e.message); }
  };
  // Invite someone. Optionally share some of my companies with them: they get access as soon as they've made their account.
  const mailFrom = () => (US.inv && US.inv.mailFrom) || '';
  function inviteModal(opts, draft = {}) {
    opts = opts || {};
    const mine = SV.companies().filter(x => x.role === 'owner');
    const pick = opts.withShare ? `<div class="field">Share these companies with them<div style="display:grid;gap:4px;margin-top:4px;max-height:180px;overflow:auto;color:var(--ink);font-size:14px">${mine.map(x => `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" class="check" data-inv-co="${esc(x.file)}"${(draft.files ? draft.files.includes(x.file) : x.file === opts.file) ? ' checked' : ''}> ${esc(x.plainName || x.name)}</label>`).join('')}</div></div>
        <label class="field">Their access<select id="iRole"><option value="edit">Can edit (partner, accountant)</option><option value="view">View only</option></select></label>` : '';
    modal(`<h2>${opts.withShare ? 'Invite someone new and share' : 'Invite someone'}</h2><p class="muted small" style="margin-top:0">You'll get a link to send them. Only the person with the link can create an account, and only once.${opts.withShare ? ' The companies you tick open for them right after they sign up.' : ''}</p>
      <div class="grid" style="gap:12px">
        <label class="field">Their name (optional, for you and their sign-up page)<input type="text" id="iName" maxlength="80" placeholder="e.g. Raj Patel"></label>
        <label class="field">Their email${mailFrom() ? ' (Ledger Desk emails the invite from ' + esc(mailFrom()) + ')' : ' (optional)'}<input type="email" id="iEmail" maxlength="120" placeholder="name@example.com" autocomplete="off"></label>
        ${mailFrom() ? '' : '<p class="small muted" style="margin:-4px 0 0">To have Ledger Desk send the email for you, set up <b>Email for invites</b> on the Logins screen. You can also make a link to send yourself.</p><button class="btn" id="iSetup" type="button">Set up invite email</button>'}
        ${pick}
        <label class="field">The link expires in<select id="iDays"><option value="1">1 day</option><option value="3">3 days</option><option value="7" selected>7 days</option><option value="14">14 days</option><option value="30">30 days</option></select></label>
      </div><p class="small" id="iErr" style="color:var(--neg)"></p>
      <div class="actions"><button class="btn" id="iCancel">Cancel</button><button class="btn primary" id="iMake">${mailFrom() ? 'Send invite' : 'Make invite link'}</button></div>`, card => {
      card.querySelector('#iCancel').onclick = closeModal;
      const emailIn = card.querySelector('#iEmail'), makeBtn = card.querySelector('#iMake');
      const nameIn = card.querySelector('#iName'), daysIn = card.querySelector('#iDays'), roleIn = card.querySelector('#iRole');
      const shareFiles = () => Array.from(card.querySelectorAll('[data-inv-co]:checked'), x => x.dataset.invCo);
      nameIn.value = draft.name || ''; emailIn.value = draft.email || ''; daysIn.value = draft.days || '7';
      if (roleIn && draft.role) roleIn.value = draft.role;
      const labelButton = () => { makeBtn.textContent = mailFrom() && emailIn.value.trim() ? 'Send invite' : 'Make invite link'; };
      emailIn.addEventListener('input', labelButton);
      labelButton();
      const setup = card.querySelector('#iSetup');
      if (setup) setup.onclick = () => {
        const pending = { name: nameIn.value, email: emailIn.value, days: daysIn.value, role: roleIn?.value, files: shareFiles() };
        mailSetup(() => inviteModal(opts, pending));
      };
      card.querySelector('#iMake').onclick = async () => {
        const name = card.querySelector('#iName').value.trim(), email = emailIn.value.trim();
        if (email && !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email)) { card.querySelector('#iErr').textContent = 'That email address doesn\'t look right.'; return; }
        const files = shareFiles(), role = roleIn?.value || 'edit';
        if (opts.withShare && !files.length) { card.querySelector('#iErr').textContent = 'Tick at least one company to share.'; return; }
        makeBtn.disabled = true; makeBtn.textContent = email && mailFrom() ? 'Sending…' : 'Making…';
        try {
          const r = await SV.post('/api/admin/invite', { name, days: card.querySelector('#iDays').value, share: files.length ? { files, role } : null });
          const base = baseUrl();
          const link = base + '/invite?code=' + r.code;
          const until = new Date(r.expires).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
          const coNames = mine.filter(x => files.includes(x.file)).map(x => x.plainName || x.name);
          const msg = (name ? 'Hi ' + name.split(' ')[0] + ',\n\n' : 'Hi,\n\n') +
            (coNames.length ? 'I\'m sharing my books in Ledger Desk with you (' + (role === 'view' ? 'view only' : 'you can work on them') + '): ' + coNames.join(', ') + '.\n\n' : 'I\'m inviting you to use Ledger Desk for your bookkeeping. Other people who use Ledger Desk cannot see your companies unless you share them. The books are saved locked. The website keeps no copy of your key: you save a recovery code, and if you forget your password and lose that code, nobody can recover the books.\n\n') +
            'Create your Ledger Desk account here (the link works once, until ' + until + '):\n' + link + '\n\n' +
            (coNames.length ? 'The companies show up in the company list at the top left once you\'re signed in. ' : '') +
            'After that, sign in any time at ' + base + ' (bookmark it).\n';
          const sender = r.mailFrom ?? mailFrom();
          const message = { id: r.id, to: email, subject: coNames.length ? 'Ledger Desk: ' + coNames.join(', ') + ' shared with you' : 'Your Ledger Desk invite', text: msg };
          async function sendInvite() {
            try { await SV.post('/api/admin/invite/email', message); }
            catch (e) { showInvite('', e.message); return; }
            showInvite(email); loadUsers();
          }
          function showInvite(sent = '', sendErr = '') {
            modal(`<h2>${sent ? 'Invite sent ✓' : 'Invite ready'}</h2>
              ${sent ? '<div class="notice" style="background:var(--accent-soft)">Emailed to <b>' + esc(sent) + '</b> from ' + esc(sender) + '. Ask them to check their spam folder if it doesn\'t arrive in a few minutes. The message below is a copy.</div>' : ''}
              ${sendErr ? '<div class="notice">' + esc(sendErr) + ' Retry the email or copy the message to send it yourself.</div>' : ''}
              <p class="small muted" style="margin-top:0">Send this to ${esc(name || 'them')}. The link is shown only now. If it gets lost, cancel it and make a new one.${coNames.length ? ' Keep Ledger Desk open now and then: your browser hands them the company keys after they sign up.' : ''}</p>
              <textarea id="iMsg" readonly style="width:100%;min-height:230px;background:var(--panel-2);border:1px solid var(--line);border-radius:6px;padding:10px;font-size:13px">${esc(msg)}</textarea>
              <div class="actions">${sendErr ? '<button class="btn" id="iRetry">Retry email</button>' : ''}<button class="btn" id="iCopyLink">Copy link only</button><a class="btn" id="iMail" href="mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('Your Ledger Desk invite')}&body=${encodeURIComponent(msg)}">Email it…</a><button class="btn primary" id="iCopy">Copy message</button></div>`, c => {
              const copy = (t, what) => navigator.clipboard.writeText(t).then(() => toast(what + ' copied'), () => { c.querySelector('#iMsg').select(); toast('Press Ctrl+C to copy'); });
              c.querySelector('#iCopy').onclick = () => copy(msg, 'Message');
              c.querySelector('#iCopyLink').onclick = () => copy(link, 'Link');
              c.querySelector('#iMail').style.textDecoration = 'none';
              c.querySelector('#iMail').style.color = 'inherit';
              const retry = c.querySelector('#iRetry');
              if (retry) retry.onclick = () => { retry.disabled = true; retry.textContent = 'Sending…'; sendInvite(); };
            });
          }
          if (email && sender) await sendInvite();
          else { showInvite(); loadUsers(); }
        } catch (e) { card.querySelector('#iErr').textContent = e.message; makeBtn.disabled = false; makeBtn.textContent = mailFrom() && emailIn.value.trim() ? 'Send invite' : 'Make invite link'; }
      };
    });
  }
  acts.uInvite = () => inviteModal({});
  const genPw = () => { const c = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; const a = new Uint32Array(12); crypto.getRandomValues(a); a.forEach(v => s += c[v % c.length]); return s.slice(0, 6) + '-' + s.slice(6); };
  acts.uReset = b => {
    const username = b.closest('tr').dataset.user, tmp = genPw();
    if (username === me.username) { pwModal(false); return; }
    if (me.web) { resetLink(username); return; }   // on the website nobody sets a password for someone else (the old Windows server still does)
    modal(`<h2>Reset password for ${esc(username)}</h2>
      <p class="muted small" style="margin-top:0">This lets them sign in again with a temporary password. <b>Their books stay locked</b> until they type the recovery code they saved when they made their account. Without the code, they start over with empty books.</p>
      <label class="field">Temporary password<input type="text" id="rPw" value="${tmp}" spellcheck="false"></label><p class="small" id="rErr" style="color:var(--neg)"></p>
      <div class="actions"><button class="btn" id="rCancel">Cancel</button><button class="btn primary" id="rSave">Reset password</button></div>`, card => {
      card.querySelector('#rCancel').onclick = closeModal;
      card.querySelector('#rSave').onclick = async () => {
        const pw = card.querySelector('#rPw').value;
        if (pw.length < 10) { card.querySelector('#rErr').textContent = 'Use at least 10 characters.'; return; }
        try { await SV.post('/api/admin/reset', { username, auth: await window.LDVault.authFor(username, pw) }); closeModal(); toast('Password reset for ' + username + '. Tell them the temporary password; they\'ll need their recovery code.'); loadUsers(); }
        catch (e) { card.querySelector('#rErr').textContent = e.message; }
      };
    });
  };
  async function resetLink(username) {
    const u = US.list.find(x => x.username === username), to = u.email || (username.includes('@') ? username : '');
    if (!to) { await L.confirmBox('No e-mail address for ' + u.name, 'A link can only go to the person\'s own e-mail address, and this login has none. They can add one in My account while signed in. A store staff login with no books can be deleted and invited again.', 'OK'); return; }
    if (!(await L.confirmBox('Send ' + u.name + ' a reset link?', 'It goes to ' + to + ', their own e-mail. It works for 30 minutes, one time. You do not see the link or their password, and their password stays the same until they open it.', 'Send a reset link'))) return;
    try { await SV.post('/api/admin/reset-link', { username }); toast('Reset link sent to ' + to); loadUsers(); } catch (e) { toast(e.message); }
  }
  acts.uToggle = async b => {
    const username = b.closest('tr').dataset.user, u = US.list.find(x => x.username === username);
    if (!u.disabled && !(await L.confirmBox('Turn off ' + u.name + '\'s login?', 'They won\'t be able to sign in. Their books are kept, and you can turn the login back on any time.', 'Turn off', true))) return;
    try { await SV.post('/api/admin/disable', { username, disabled: !u.disabled }); toast(u.disabled ? 'Login turned on' : 'Login turned off'); loadUsers(); } catch (e) { toast(e.message); }
  };

  acts.uDelete = async b => {
    const username = b.closest('tr').dataset.user, u = US.list.find(x => x.username === username);
    if (u.companies) { await L.confirmBox('Can\'t delete ' + u.name, u.name + ' owns ' + u.companies + ' compan' + (u.companies === 1 ? 'y' : 'ies') + ' of books. Deleting the login would lose those books, so use "Turn off" instead.', 'OK'); return; }
    if (!(await L.confirmBox('Delete ' + u.name + '\'s login for good?', 'They are signed out everywhere and removed from every company and store that was shared with them. This can\'t be undone. To stop someone for now, use "Turn off" instead.', 'Delete', true))) return;
    try { await SV.post('/api/admin/delete', { username }); toast('Login deleted: ' + username); loadUsers(); } catch (e) { toast(e.message); }
  };

  // pictures, video and ads need TrivediAI; TrivediAI off takes them with it. Returns the other box that has to follow, or null.
  const appFollow = el => { const other = el.dataset.app === 'aimedia' && el.checked ? 'ai' : el.dataset.app === 'ai' && !el.checked ? 'aimedia' : ''; const o = other && el.closest('tr').querySelector('input[data-app="' + other + '"]'); if (!o || o.checked === el.checked) return null; o.checked = el.checked; return o; };
  acts.uApp = async el => {   // owner: turn one app on or off for one person
    const username = el.closest('tr').dataset.user, k = el.dataset.app, on = el.checked, n = (APP_NAMES.find(x => x[0] === k) || [k, k])[1];
    const o = appFollow(el), apps = { [k]: on }; if (o) apps[o.dataset.app] = on;
    try { await SV.post('/api/admin/apps', { username, apps }); toast(n + (on ? ' turned on for ' : ' turned off for ') + username); } catch (e) { el.checked = !on; toast(e.message); }
    loadUsers();
  };
  acts.uPick = el => { const username = el.closest('tr').dataset.user, o = appFollow(el), p = (US.pick[username] = US.pick[username] || {}); p[el.dataset.app] = el.checked; if (o) p[o.dataset.app] = o.checked; };   // remembered across the 4-second refresh
  acts.uApprove = async el => {
    const tr = el.closest('tr'), username = tr.dataset.user, apps = {};
    tr.querySelectorAll('input[data-app]').forEach(c => { apps[c.dataset.app] = c.checked; });
    try { await SV.post('/api/admin/approve', { username, apps }); toast('Approved: ' + username); } catch (e) { toast(e.message); }
    loadUsers();
  };
  acts.uDeny = async el => {
    const username = el.closest('tr').dataset.user;
    if (!(await L.confirmBox('Deny ' + username + '?', 'Their sign-up is removed. They can sign up again later if they want.', 'Deny', true))) return;
    try { await SV.post('/api/admin/deny', { username }); toast('Sign-up denied: ' + username); } catch (e) { toast(e.message); }
    loadUsers();
  };
  acts.uLedger = async el => {   // owner only: lets a store-back-office-only person use Ledger Desk too (or takes it away again)
    const username = el.closest('tr').dataset.user, can = el.checked;
    try { await SV.post('/api/admin/pos-only', { username, value: !can }); toast(can ? 'Ledger Desk turned on for ' + username : 'Ledger Desk turned off for ' + username); } catch (e) { el.checked = !can; toast(e.message); }
    loadUsers();
  };

  // ----- Company & Backup: books set aside after "I lost my recovery code", opened again with the old code or old password -----
  if (me.setAside) {
    const base = views.settings;
    views.settings = () => base() + `<div class="panel ldk-dk" id="setAsidePanel" style="margin-top:16px"><h2>Set-aside books</h2>
      <p class="muted small" style="margin-top:0">You started over once without your recovery code. ${me.setAside === 1 ? 'One company is' : me.setAside + ' companies are'} still here, locked. If you have found your old recovery code, or remember your old password, you can open ${me.setAside === 1 ? 'it' : 'them'} again.</p>
      <button class="btn primary" data-act="saOpen">Open set-aside books</button></div>`;
  }
  acts.saOpen = () => {
    modal(`<h2 class="ldk-dk">Open set-aside books</h2>
      <label class="field" for="saCode">Old recovery code (or your old password)</label>
      <div class="ldk-secret"><input type="password" id="saCode" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="btn" type="button" id="saShow" aria-pressed="false" aria-label="Show the old code or password">Show</button></div>
      <label class="field">Your password now<input type="password" id="saPw" autocomplete="current-password"></label>
      <p class="small" id="saErr" role="alert" style="color:var(--neg)"></p>
      <div class="actions"><button class="btn" id="saCancel">Cancel</button><button class="btn primary" id="saGo">Open my old books</button></div>`, card => {
      card.querySelector('#saCancel').onclick = closeModal;
      card.querySelector('#saShow').onclick = e => {
        const i = card.querySelector('#saCode'), show = i.type === 'password'; i.type = show ? 'text' : 'password';
        e.target.textContent = show ? 'Hide' : 'Show'; e.target.setAttribute('aria-pressed', show); e.target.setAttribute('aria-label', (show ? 'Hide' : 'Show') + ' the old code or password');
      };
      card.querySelector('#saGo').onclick = async () => {
        const V = window.LDVault, typed = card.querySelector('#saCode').value.trim(), pw = card.querySelector('#saPw').value, b = card.querySelector('#saGo');
        const err = m => { card.querySelector('#saErr').textContent = m; b.disabled = false; b.textContent = 'Open my old books'; };
        if (!typed || !pw) return err('Type both.');
        b.disabled = true; b.textContent = 'Opening…';
        try {
          try { await V.unlockWithPassword(me.vault, pw); } catch (e) { return err('Your password now is not right.'); }
          const auth = await V.authFor(me.username, pw);
          let opened = 0;
          for (const set of (await SV.api('/api/setaside')).sets) {
            let old = null;
            try { old = await V.unlockWithRecovery({ rec: set.rec }, typed); } catch (e) { /* not the code of this set */ }
            if (!old && set.pw) try { old = await V.unlockWithPassword({ pw: set.pw }, typed); } catch (e) { /* nor the password */ }
            if (!old) continue;
            const priv = await V.openPrivate(old, set.priv), files = [];
            for (const c of set.companies) { if (!c.key) continue; try { files.push({ file: c.file, key: await V.lockCompanyKeyFor(SV.me.pub, await V.unlockCompanyKey(priv, c.key)) }); } catch (e) { /* left set aside */ } }
            if (files.length) opened += (await SV.post('/api/setaside/restore', { auth, stamp: set.stamp, files })).restored;
          }
          if (!opened) return err('That does not open the set-aside books. Check it and try again.');
          await SV.flushed(); location.reload();
        } catch (e) { err(e.message); }
      };
    });
  };

  // ----- someone you share with started over: they get the company back only if you say yes -----
  const darkBox = () => { const h = $('#modalCard h2'); if (h) h.classList.add('ldk-dk'); };   // dark in a light theme too (keys.js)
  const asked = new Set();
  async function askApprovals() {
    if (!SV.share.approvals || !$('#modal').hidden) return;
    const list = await SV.share.approvals(), first = list.find(x => !asked.has(x.username));
    if (!first) return;
    asked.add(first.username);
    const mine = list.filter(x => x.username === first.username), names = mine.map(x => (SV.companies().find(c => c.file === x.file) || {}).plainName || 'a company');
    const answer = L.confirmBox(first.name + ' reset their password. Give them access again?', first.name + ' (' + first.username + ') reset their password without their recovery code and started with a new key. They had access to: ' + names.join(', ') + '. Say yes only if you have checked it was really them, for example by phoning them: someone who got into their e-mail could have done this.', 'Give access again');
    darkBox();
    if (!(await answer)) return;
    try { for (const x of mine) await SV.share.add(x.file, x.username, x.role, true); toast(first.name + ' can open ' + names.join(', ') + ' again.'); SH.file = null; SH.all = null; if (L.view === 'share') L.render(); }
    catch (e) { toast(e.message); }
  }
  if (me.web) { setTimeout(askApprovals, 2500); setInterval(askApprovals, 30000); }
  acts.shApprove = async b => {
    const username = b.closest('tr').dataset.user, m = SH.members.find(x => x.username === username);
    const answer = L.confirmBox('Give ' + m.name + ' access again?', 'Only if you have checked it was really them who reset the password.', 'Give access again');
    darkBox();
    if (!(await answer)) return;
    try { await SV.share.add(SV.current().file, username, m.role, true); toast(m.name + ' can open ' + L.S.company + ' again.'); SH.file = null; SH.all = null; L.render(); } catch (e) { toast(e.message); }
  };

  // ----- Company & Backup: bring companies over from the desktop app -----
  const baseSettings = views.settings;
  views.settings = () => baseSettings() + `<div class="panel" style="margin-top:16px"><h2>Bring companies from the desktop app</h2>
    <p class="muted small" style="margin-top:0">On the PC that has the desktop Ledger Desk, open <b>Documents\\Ledger Desk\\Companies</b>. Pick one or more company files (.json) here and each becomes a company in your login, locked with your key. The originals aren't changed (delete them afterwards if others can see that PC). A backup file saved with "Save backup file…" works too.</p>
    <label class="btn" for="upCo">Choose company files…</label><input type="file" id="upCo" accept=".json" multiple hidden><span class="small muted" id="upMsg" style="margin-left:10px"></span></div>`;
  const baseAfter = afterRender.settings;
  afterRender.settings = () => {
    if (baseAfter) baseAfter();
    $('#upCo').addEventListener('change', async e => {
      const files = Array.from(e.target.files), done = [], bad = [];
      $('#upMsg').innerHTML = '<span class="spin"></span>Uploading…';
      await SV.flushed();
      for (const f of files) {
        try {
          const text = await f.text(), d = JSON.parse(text);
          if (!d || !Array.isArray(d.accounts) || !Array.isArray(d.txns)) throw new Error('not a Ledger Desk company file');
          const name = d.company || f.name.replace(/\.json$/i, '').replace(/^LedgerDesk-backup-/, '');
          d.company = name;
          await SV.createLocked(SV.newFile(), JSON.stringify(d, null, 1));
          done.push(name);
        } catch (err) { bad.push(f.name + ': ' + err.message); }
      }
      e.target.value = '';
      $('#upMsg').textContent = '';
      modal(`<h2>${done.length ? 'Companies added' : 'Nothing added'}</h2>${done.length ? '<p>' + done.map(esc).join('<br>') + '</p>' : ''}${bad.length ? '<p class="small" style="color:var(--neg)">' + bad.map(esc).join('<br>') + '</p>' : ''}
        <p class="small muted">Pick a company at the top left to open it.</p><div class="actions"><button class="btn primary" id="upOk">OK</button></div>`, c => {
        c.querySelector('#upOk').onclick = () => { closeModal(); if (done.length) location.reload(); };
      });
    });
  };
  // ----- company files waiting on the server (put there by the owner or Claude) -----
  const IMP = { files: [] };
  async function checkImports() { try { IMP.files = (await SV.api('/api/import/list')).files; } catch (e) { IMP.files = []; } if (IMP.files.length) { if (L.view === 'settings') L.render(); toast(IMP.files.length + ' company file' + (IMP.files.length === 1 ? ' is' : 's are') + ' waiting to come in.', 'Bring them in', () => acts.impBring()); } }
  checkImports();
  const baseSettings2 = views.settings;
  views.settings = () => (IMP.files.length ? `<div class="notice" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span><b>${IMP.files.length} company file${IMP.files.length === 1 ? ' is' : 's are'} waiting to come in</b> (${IMP.files.map(f => esc(f.name.replace(/\.json$/i, ''))).join(', ')}). They'll be locked with your key, and the plain copies on the server are removed.</span><button class="btn primary" data-act="impBring">Bring them in</button></div>` : '') + baseSettings2();
  acts.impBring = async () => {
    const have = new Set(window.ledgerFile.companies.list().list.map(c => String(c.name).toLowerCase()));
    const done = [], skipped = [], bad = [];
    await SV.flushed();
    SV.banner('Bringing in companies…', 'info');
    for (const f of IMP.files) {
      try {
        const { text } = await SV.api('/api/import/file?name=' + encodeURIComponent(f.name));
        const d = JSON.parse(text);
        if (!d || !Array.isArray(d.accounts) || !Array.isArray(d.txns)) throw new Error('not a Ledger Desk company file');
        const name = d.company || f.name.replace(/\.json$/i, '');
        if (have.has(name.toLowerCase())) { skipped.push(name); continue; }
        d.company = name;
        await SV.createLocked(SV.newFile(), JSON.stringify(d, null, 1));
        await SV.post('/api/import/done', { name: f.name });
        have.add(name.toLowerCase());
        done.push(name + ' (' + d.txns.length + ' transactions)');
      } catch (e) { bad.push(f.name + ': ' + e.message); }
    }
    SV.banner(null);
    modal(`<h2>${done.length ? 'Companies brought in' : 'Nothing brought in'}</h2>${done.length ? '<p>' + done.map(esc).join('<br>') + '</p>' : ''}
      ${skipped.length ? '<p class="small">Already here, so skipped (the waiting copy was left on the server): ' + skipped.map(esc).join(', ') + '</p>' : ''}
      ${bad.length ? '<p class="small" style="color:var(--neg)">' + bad.map(esc).join('<br>') + '</p>' : ''}
      <p class="small muted">Pick a company at the top left to open it.</p><div class="actions"><button class="btn primary" id="impOk">OK</button></div>`, c => {
      c.querySelector('#impOk').onclick = () => { closeModal(); location.reload(); };
    });
  };
  // ----- Sharing screen: share companies with partners and accountants -----
  const SH = { file: null, members: null, err: '', all: null };
  const ROLE_LABEL = { edit: 'Can edit', view: 'View only' };
  const nav = $('#nav'), setBtn = nav.querySelector('[data-view="settings"]');
  const shBtn = document.createElement('button'); shBtn.dataset.view = 'share'; shBtn.textContent = 'Sharing';
  setBtn.insertAdjacentElement('beforebegin', shBtn);
  async function loadShare(file) {
    SH.file = file; SH.members = null; SH.err = '';
    try { SH.members = (await SV.share.list(file)).members; } catch (e) { SH.err = /not found/i.test(e.message) ? 'Add something to this company first (for example import a statement), then you can share it.' : e.message; SH.members = []; }
    if (L.view === 'share') L.render();
  }
  async function loadAll() {
    const mine = SV.companies().filter(x => x.role === 'owner'), all = {};
    for (const x of mine) { try { all[x.file] = (await SV.share.list(x.file)).members; } catch (e) { all[x.file] = []; } }
    SH.all = all; if (L.view === 'share') L.render();
  }
  const people = ms => ms && ms.length ? ms.map(m => esc(m.name) + ' <span class="muted small">(' + (m.pending ? 'waiting for sign-up' : ROLE_LABEL[m.role].toLowerCase()) + ')</span>').join(', ') : '<span class="muted small">only you</span>';
  views.share = () => {
    const c = SV.current(), mine = SV.companies().filter(x => x.role === 'owner'), fromOthers = SV.companies().filter(x => x.role !== 'owner');
    if (c.role === 'owner' && SH.file !== c.file) loadShare(c.file);
    if (!SH.all) { SH.all = {}; loadAll(); }
    const users = (US.list || []).filter(u => !u.disabled && u.username !== me.username);
    const waiting = SV.share.waitingIn;
    let top;
    if (c.role !== 'owner') {
      top = `<div class="panel" style="border-color:var(--accent)"><h2>🤝 ${esc(c.plainName || L.S.company)} is shared with you</h2>
        <p style="margin:0 0 10px"><b>${esc(c.ownerName || c.owner)}</b> owns this company. Your access: <b>${ROLE_LABEL[c.role] || c.role}</b>${c.role === 'view' ? ': you can look, run reports and ask the AI, but changes aren\'t saved.' : ': you can work on these books, and your changes are saved for everyone with access.'}</p>
        <button class="btn danger" data-act="shLeave">Leave this company</button></div>`;
    } else {
      top = `<div class="panel"><h2>Who can open ${esc(L.S.company)}</h2>
      <p class="muted small" style="margin-top:0">Share with a partner or accountant. They work in the same books from their own login and see only the companies you share. The company stays locked: your browser hands them its key. ${me.web ? esc(window.LDKeys.about(me.booksPrivacy, me.booksPrivacyUntil)) : ''}</p>
      ${SH.err ? '<div class="notice">' + esc(SH.err) + '</div>' : ''}
      ${SH.members && SH.members.length ? `<div class="table-wrap"><table><thead><tr><th>Person</th><th>Access</th><th>Since</th><th></th></tr></thead><tbody>
        ${SH.members.map(m => `<tr data-user="${esc(m.username)}"><td>${esc(m.name)} <span class="muted small">(${esc(m.username)})</span>${m.again ? ' <span class="chip">reset their password: waiting for your OK</span>' : m.pending ? ' <span class="chip">waiting for them to sign up</span>' : ''}${m.disabled ? ' <span class="chip">login turned off</span>' : ''}</td>
          <td><select data-sh-role aria-label="Access"><option value="edit"${m.role === 'edit' ? ' selected' : ''}>Can edit</option><option value="view"${m.role === 'view' ? ' selected' : ''}>View only</option></select></td>
          <td class="small">${m.added ? esc(new Date(m.added).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })) : ''}</td>
          <td style="text-align:right">${m.again ? '<button class="btn sm primary" data-act="shApprove">Give access again</button> ' : ''}<button class="btn sm danger" data-act="shRemove">Remove access</button></td></tr>`).join('')}
        </tbody></table></div>` : SH.members ? (SH.err ? '' : '<p class="small muted">You have not shared this company with anyone.</p>') : '<p class="small muted"><span class="spin"></span>Loading…</p>'}
      <h3 style="font-size:13px;margin:16px 0 6px">Share with someone who already has a login</h3>
      <div class="form-row">
        <label class="field">Their user name<input type="text" id="shUser" list="shUsers" autocapitalize="off" spellcheck="false" placeholder="user name" style="min-width:200px"></label>
        <datalist id="shUsers">${users.map(u => `<option value="${esc(u.username)}">${esc(u.name)}</option>`).join('')}</datalist>
        <label class="field">Access<select id="shRole"><option value="edit">Can edit (partner, accountant)</option><option value="view">View only</option></select></label>
        <button class="btn primary" data-act="shAdd">Share ${esc(L.S.company)}</button>
        ${mine.length > 1 ? `<button class="btn" data-act="shAddAll">Share all ${mine.length} of my companies</button>` : ''}
      </div>
      ${me.admin ? `<h3 style="font-size:13px;margin:16px 0 6px">Share with someone new</h3><p class="small muted" style="margin:0 0 8px">Makes an invite link. You choose the companies; they open for the person as soon as they create their account.</p><button class="btn" data-act="shInvite">Invite someone new and share…</button>` : '<p class="small muted" style="margin-top:12px">To share with someone who has no login yet, ask the owner of this server to invite them.</p>'}
      <p class="small muted" style="margin:14px 0 0"><b>Remove access</b> works right away and gives the company a new key, so their old key stops working. Anything they already saw or exported, they keep.</p></div>`;
    }
    return `<div class="page-head"><div><h1>Sharing</h1><p class="sub">Work on the same books with partners and accountants. Pick a company at the top left to change who can open it.</p></div></div>
      ${waiting.length ? '<div class="notice">' + esc(Array.from(new Set(waiting)).join(', ')) + ' is sharing ' + (waiting.length === 1 ? 'a company' : waiting.length + ' companies') + ' with you. ' + (waiting.length === 1 ? 'It appears' : 'They appear') + ' here after they next open Ledger Desk (if you started over, they have to say yes first).</div>' : ''}
      ${top}
      ${mine.length ? `<div class="panel" style="margin-top:16px;padding:0"><div style="padding:16px 16px 4px"><h2 style="margin:0">Your companies</h2></div><div class="table-wrap"><table><thead><tr><th>Company</th><th>Shared with</th><th></th></tr></thead><tbody>
        ${mine.map(x => `<tr data-file="${esc(x.file)}"><td>${esc(x.plainName || x.name)}${x.file === c.file ? ' <span class="chip cc">open</span>' : ''}</td><td>${SH.all && SH.all[x.file] ? people(SH.all[x.file]) : '<span class="spin"></span>'}</td><td style="text-align:right">${x.file === c.file ? '' : '<button class="btn sm" data-act="shOpen">Open to share</button>'}</td></tr>`).join('')}
      </tbody></table></div></div>` : ''}
      ${fromOthers.length ? `<div class="panel" style="margin-top:16px;padding:0"><div style="padding:16px 16px 4px"><h2 style="margin:0">Shared with you</h2></div><div class="table-wrap"><table><thead><tr><th>Company</th><th>Owner</th><th>Your access</th><th></th></tr></thead><tbody>
        ${fromOthers.map(x => `<tr data-file="${esc(x.file)}"><td>${esc(x.plainName || x.name)}${x.file === c.file ? ' <span class="chip cc">open</span>' : ''}</td><td>${esc(x.ownerName || x.owner)}</td><td>${ROLE_LABEL[x.role] || x.role}</td><td style="text-align:right">${x.file === c.file ? '' : '<button class="btn sm" data-act="shOpen">Open</button>'}</td></tr>`).join('')}
      </tbody></table></div></div>` : ''}`;
  };
  afterRender.share = () => {
    document.querySelectorAll('[data-sh-role]').forEach(sel => sel.addEventListener('change', async e => {
      e.stopPropagation();
      const username = sel.closest('tr').dataset.user;
      try { await SV.share.role(SV.current().file, username, sel.value); toast(username + ' now has ' + ROLE_LABEL[sel.value].toLowerCase() + ' access'); loadShare(SV.current().file); loadAll(); } catch (x) { toast(x.message); }
    }));
  };
  // Company & Backup: hide "Erase all data" for companies you don't own, and point to Sharing
  const baseSettings3 = views.settings;
  views.settings = () => {
    let h = baseSettings3();
    const c = SV.current();
    const eraseButton = '<button class="btn danger" data-act="wipe">Erase all data…</button>';
    if (c.role !== 'owner') h = h.replace(eraseButton, '<p class="small muted">Only the owner can erase or delete this company.</p>');
    else if (c.saved) h = h.replace(eraseButton, eraseButton + ' <button class="btn danger" data-act="deleteCompany">Delete company…</button>');
    return (c.role !== 'owner' ? `<div class="notice" style="background:var(--accent-soft)">🤝 ${esc(c.ownerName || c.owner)} shared this company with you (${(ROLE_LABEL[c.role] || '').toLowerCase()}). <button class="link" data-act="goto" data-v="share">Sharing</button></div>` : '') + h;
  };
  acts.deleteCompany = async button => {
    const c = SV.current();
    if (c.role !== 'owner' || !c.saved) return;
    const name = L.S.company;
    if (!(await L.confirmBox('Delete ' + name + '?', 'This permanently deletes its books and removes the company from everyone’s list. Save a backup first if you may need the books later.', 'Delete company', true))) return;
    button.disabled = true;
    SV.banner('Deleting ' + name + '…', 'info');
    try { await SV.deleteCompany(c.file); }
    catch (e) { button.disabled = false; SV.banner(e.message, 'err'); }
  };
  if (me.admin && !US.list) loadUsers();
  acts.shOpen = b => window.ledgerFile.companies.switchTo(b.closest('tr').dataset.file);
  acts.shInvite = () => inviteModal({ withShare: true, file: SV.current().file });
  acts.shAdd = async () => {
    const username = $('#shUser').value.trim(), role = $('#shRole').value;
    if (!username) { toast('Type their user name'); return; }
    try { const u = await SV.share.add(SV.current().file, username, role); toast('Shared ' + L.S.company + ' with ' + u.name + ' (' + ROLE_LABEL[role].toLowerCase() + ')'); loadShare(SV.current().file); loadAll(); }
    catch (e) { toast(e.message); }
  };
  acts.shAddAll = async () => {
    const username = $('#shUser').value.trim(), role = $('#shRole').value;
    if (!username) { toast('Type their user name first'); return; }
    const mine = SV.companies().filter(x => x.role === 'owner');
    if (!(await L.confirmBox('Share all ' + mine.length + ' companies?', username + ' will get ' + ROLE_LABEL[role].toLowerCase() + ' access to: ' + mine.map(x => x.plainName || x.name).join(', ') + '. You can remove access to any of them later.', 'Share all'))) return;
    SV.banner('Sharing…', 'info');
    const done = [], bad = [];
    for (const x of mine) { try { await SV.share.add(x.file, username, role); done.push(x.plainName || x.name); } catch (e) { bad.push((x.plainName || x.name) + ': ' + e.message); if (/no other login|needs to sign in/.test(e.message)) break; } }
    SV.banner(null);
    modal(`<h2>${done.length ? 'Shared' : 'Not shared'}</h2>${done.length ? '<p>' + esc(username) + ' can now open (' + ROLE_LABEL[role].toLowerCase() + '):<br>' + done.map(esc).join('<br>') + '</p>' : ''}${bad.length ? '<p class="small" style="color:var(--neg)">' + bad.map(esc).join('<br>') + '</p>' : ''}<div class="actions"><button class="btn primary" id="shOk">OK</button></div>`, c => { c.querySelector('#shOk').onclick = closeModal; });
    loadShare(SV.current().file); loadAll();
  };
  acts.shRemove = async b => {
    const username = b.closest('tr').dataset.user;
    if (!(await L.confirmBox('Remove ' + username + '\'s access to ' + L.S.company + '?', 'They won\'t be able to open it any more. The company gets a new key right away. Anything they already saw or exported, they keep.', 'Remove access', true))) return;
    SV.banner('Removing access and re-locking ' + L.S.company + '…', 'info');
    try { await SV.share.remove(SV.current().file, username); SV.banner(null); toast(username + ' can no longer open ' + L.S.company); }
    catch (e) { SV.banner(null); toast(e.message); }
    loadShare(SV.current().file); loadAll();
  };
  acts.shLeave = async () => {
    const c = SV.current();
    if (!(await L.confirmBox('Leave ' + (c.plainName || L.S.company) + '?', 'You won\'t be able to open it any more unless ' + (c.ownerName || c.owner) + ' shares it with you again. Their books are not changed.', 'Leave', true))) return;
    try { await SV.share.leave(c.file); const other = SV.companies().find(x => x.file !== c.file); if (other) window.ledgerFile.companies.switchTo(other.file); else location.reload(); } catch (e) { toast(e.message); }
  };
  try {
    if (sessionStorage.getItem('ld-company-deleted')) {
      sessionStorage.removeItem('ld-company-deleted');
      toast(SV.current().saved ? 'Company deleted.' : 'Company deleted. No saved companies remain.');
    }
  } catch (e) {}
  if (L.view === 'settings') L.render();
})();
