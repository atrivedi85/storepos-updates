/* /account — profile, password, two-step sign-in, signed-in devices, and what I can open (hotels, companies, stores, apps: /api/my-access). Uses the same server calls as Ledger Desk. */
(function () {
  'use strict';
  var yr = document.getElementById('y'); if (yr) yr.textContent = new Date().getFullYear();   // here, because the page's rules block a script written in the page
  var V = window.LDVault, app = document.getElementById('app'), me = null, tfa = null, sessions = [], access = null, coNames = {}, activity = [], bo = null;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ROLE = { owner: 'Owner', manager: 'Manager', cashier: 'Cashier', reports: 'Reports only' };
  function api(method, path, body) {
    return fetch(path, { method: method, credentials: 'same-origin', headers: body !== undefined ? { 'x-ld': '1', 'Content-Type': 'application/json' } : { 'x-ld': '1' }, body: body !== undefined ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || 'The server said ' + r.status); e.status = r.status; throw e; } return d; }); });
  }
  var when = function (t) { return t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never'; };
  var note = {};   // messages shown under each box
  function msg(k, ok) { return note[k] ? '<p class="' + (ok || note[k + '_ok'] ? 'ok' : 'err') + '" role="status">' + esc(note[k]) + '</p>' : ''; }

  function view() {
    var tfaOn = tfa && tfa.method;
    app.innerHTML =
      '<div class="two"><div>' +
      '<div class="card"><h2>Profile</h2><dl class="kv"><dt>Name</dt><dd>' + esc(me.name) + '</dd><dt>User name</dt><dd>' + esc(me.username) + '</dd><dt>Email</dt><dd>' + (me.email ? esc(me.email) : '<span style="color:var(--muted);font-weight:500">Not set. Turning on two-step sign-in by email saves it.</span>') + '</dd><dt>Account type</dt><dd>' + (me.admin ? 'Site owner' : me.posOnly ? 'Store back office' : 'Standard') + '</dd></dl></div>' +
      '<div class="card"><h2>Change password</h2><p>The same password is used for the Store POS back office, Ledger Desk and PdfStudio. Your other devices are signed out when you change it.</p>' +
      '<label class="lbl" for="pOld">Current password</label><input class="f" id="pOld" type="password" autocomplete="current-password">' +
      '<label class="lbl" for="pNew">New password (at least 10 characters; a few unrelated words is best)</label><input class="f" id="pNew" type="password" autocomplete="new-password">' +
      '<label class="lbl" for="pNew2">New password again</label><input class="f" id="pNew2" type="password" autocomplete="new-password">' +
      msg('pw') + '<div class="row" style="margin-top:14px"><button class="btn pri sm" id="pSave">Save new password</button></div></div>' +
      '<div class="card"><h2>Two-step sign-in</h2>' + tfaBox(tfaOn) + '</div>' +
      '</div><div>' +
      '<div class="card" id="myApps"><h2>My apps and access</h2>' + accessBox() + '</div>' +
      booksCard() +
      '<div class="card" id="activity"><h2>Sign-in activity</h2><p>Password changes and resets on your account, newest first.</p>' + activityBox() + '</div>' +
      '<div class="card"><h2>Signed-in devices</h2><p>Everywhere you are signed in right now. If you see one you don\'t know, sign it out and change your password.</p>' + devicesBox() + msg('dev') + '</div>' +
      '</div></div>';
    bind();
  }
  function tfaBox(on) {
    var s = '<p>' + (on ? '<span class="pill g">On</span> ' + (tfa.method === 'app' ? 'Codes come from your authenticator app.' : 'A code is emailed to ' + esc(tfa.email || 'you') + '.') : '<span class="pill w">Off</span> Add a 6-digit code to your sign-in for extra safety.') + '</p>';
    if (tfa && tfa.required) s += '<p>The site owner requires two-step sign-in for everyone.</p>';
    if (note.tfaStep === 'app') s += '<p>Add this key to your authenticator app (Google Authenticator, Microsoft Authenticator…), or open it from your phone: <a href="' + esc(note.tfaUri) + '">add to authenticator</a>.</p><p><code style="font-size:16px;font-weight:700;word-break:break-all">' + esc(note.tfaSecret) + '</code></p><label class="lbl" for="tCode">Then type the 6-digit code it shows</label><input class="f" id="tCode" inputmode="numeric" maxlength="7" autocomplete="one-time-code"><div class="row" style="margin-top:12px"><button class="btn pri sm" id="tAppOk">Turn on</button><button class="btn line sm" id="tCancel">Cancel</button></div>';
    else if (note.tfaStep === 'email') s += '<p>We emailed a code to ' + esc(note.tfaTo) + '. It works for 10 minutes.</p><label class="lbl" for="tCode">6-digit code</label><input class="f" id="tCode" inputmode="numeric" maxlength="7" autocomplete="one-time-code"><div class="row" style="margin-top:12px"><button class="btn pri sm" id="tEmailOk">Turn on</button><button class="btn line sm" id="tCancel">Cancel</button></div>';
    else s += '<div class="row">' + (on ? (tfa.required ? '' : '<button class="btn line sm" id="tOff">Turn off</button>') + (tfa.trusted ? '<button class="btn line sm" id="tForget">Forget trusted devices (' + tfa.trusted + ')</button>' : '') : '') + '<button class="btn ' + (on ? 'line' : 'pri') + ' sm" id="tAppStart">' + (on ? 'Switch to' : 'Use') + ' an authenticator app</button>' + (tfa && tfa.canEmail ? '<button class="btn line sm" id="tEmailStart">' + (on ? 'Switch to' : 'Use') + ' email codes</button>' : '') + '</div>' +
      (tfa && !tfa.canEmail ? '<p style="font-size:14px">Email codes are not set up on this site yet, so the authenticator app is the way to go.</p>' : '') +
      (note.tfaStep === 'emailAsk' ? '' : '');
    return s + msg('tfa');
  }
  var HOTEL_ROLE = { master: 'Master', owner: 'Owner', manager: 'Manager', desk: 'Front desk', night: 'Night auditor', hks: 'Housekeeping supervisor', hk: 'Housekeeping' };
  var BOOKS_ROLE = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view', accountant: 'Accountant', bookkeeper: 'Bookkeeper' };
  function appHead(name, sub) { return '<div class="apph"><h3>' + name + '</h3>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>'; }
  function appRow(title, pills, btn) { return '<div class="approw"><div class="appnm"><b>' + title + '</b>' + (pills ? ' ' + pills : '') + '</div>' + btn + '</div>'; }
  function openBtn(href, label, extra) { return '<a class="btn line sm" href="' + href + '"' + (extra || '') + '>' + (label || 'Open') + '</a>'; }
  var none = function (t) { return '<p class="apnone">' + t + '</p>'; };
  function accessBox() {
    if (!access) return '<p class="err" role="status">The list could not be loaded just now. Refresh the page to try again.</p>';
    var A = access.apps || {}, h = '', hot = access.hotel || {}, pos = (access.pos || {}).stores || [], co = (access.books || {}).companies || [];
    (access.notes || []).forEach(function (n) { h += '<p class="apnote" role="status">' + esc(n) + '</p>'; });
    if (A.hotel) {
      h += appHead('Hotel Desk', 'Front desk for hotels');
      if (hot.error) h += none('Hotel Desk could not be reached just now.');
      else if (!(hot.hotels || []).length && hot.canAddHotel) h += appRow('Your hotel', '<span class="pill">Private</span>', openBtn('/hotel/', 'Set up your hotel'));
      else if (!(hot.hotels || []).length) h += none(hot.linked ? 'No hotels yet.' : 'No hotels yet. The hotel owner adds your email (' + esc(access.user && access.user.email || 'not set') + ') in Hotel Desk, Setup, Logins.');
      else h += hot.hotels.map(function (x) { return appRow(esc(x.name), '<span class="pill">' + esc(HOTEL_ROLE[x.role] || x.roleName || x.role) + '</span>' + (x.status && x.status !== 'active' ? ' <span class="pill w">Turned off</span>' : ''), openBtn('/hotel/#hotel=' + encodeURIComponent(x.id), 'Open', ' aria-label="Open ' + esc(x.name) + ' in Hotel Desk"')); }).join('');
    }
    if (A.books) {
      var named = co.some(function (c) { return coNames[c.file]; }), mine = 0;
      h += appHead('Ledger Desk', 'Bookkeeping and accounts');
      if ((access.books || {}).error) h += none('Ledger Desk companies could not be read just now.');
      else if (!co.length) h += none('No companies yet.');
      else {
        h += co.map(function (c) {
          var nm = coNames[c.file] || (c.own ? 'My company' + (co.filter(function (x) { return x.own; }).length > 1 ? ' ' + (++mine) : '') : 'Company shared by ' + (c.ownerName || 'the owner'));
          var pending = !c.key;
          return appRow(esc(nm), '<span class="pill">' + esc(BOOKS_ROLE[c.role] || c.role) + '</span>' + (pending ? ' <span class="pill w">Waiting for the owner</span>' : ''), pending ? '' : '<button class="btn line sm" data-co="' + esc(c.file) + '" aria-label="Open ' + esc(nm) + ' in Ledger Desk">Open</button>');
        }).join('');
        if (!named) h += '<div class="apnames"><p class="apnone">Company names are locked with your password.</p><div class="row"><input class="f" id="coPw" type="password" autocomplete="current-password" placeholder="Your password" aria-label="Your password"><button class="btn line sm" id="coShow">Show names</button></div>' + msg('co') + '</div>';
      }
    }
    var rest = (access.rest || {}).places || [];
    if (A.rest || rest.length) {   // Restaurant Desk (Dec 23 2026); its own tab has the rest
      h += appHead('Restaurant POS', 'Restaurant Desk');
      h += rest.map(function (p) { return appRow(esc(p.name), '<span class="pill">' + esc(ROLE[p.role] || p.role) + '</span>' + (p.status === 'pending' ? ' <span class="pill w">Waiting for approval</span>' : p.status !== 'active' ? ' <span class="pill w">Turned off</span>' : ''), p.status === 'active' ? openBtn('/restaurant/office/', 'Open back office', ' aria-label="Open back office for ' + esc(p.name) + '"') : ''); }).join('');
      h += rest.length ? '' : appRow('Your restaurant', '', openBtn('#restaurant', 'Add your restaurant'));
    }
    if (A.pos) {
      h += appHead('Store POS', 'Back office for your stores');
      if ((access.pos || {}).error) h += none('Your stores could not be read just now.');
      else if (!pos.length) h += none('You are not a member of a store yet. On the store PC, open Store POS → Settings → Tablets → <b>Link to my Trivedi account</b>, or ask the store owner to invite you.');
      else h += pos.map(function (s) { return appRow(esc(s.name), '<span class="pill">' + esc(ROLE[s.role] || s.role) + '</span>' + (s.pending ? ' <span class="pill w">Waiting for approval</span>' : ''), s.pending ? '' : openBtn('/backoffice/?store=' + encodeURIComponent(s.storeId), 'Open back office', ' aria-label="Open back office for ' + esc(s.name) + '"')); }).join('');
    }
    if (bo && ((bo.me && bo.me.admin) || (bo.places || []).length)) {   // Back Office (cash book): only for a login it is turned on for
      h += appHead('Back Office', 'Cash book for your hotels and stores');
      h += appRow((bo.places || []).filter(function (p) { return p.active; }).map(function (p) { return esc(p.name); }).join(', ') || 'Nothing set up yet', '<span class="apsub">Sales, cash in, money out, cash on hand</span>', openBtn('/office/', 'Open'));
    }
    var more = [];
    if (A.ai || A.aimedia || (me && me.admin)) more.push(appRow('TrivediAI', '<span class="apsub">Your AI assistant. Also an Android app.</span>', openBtn('/ai/', 'Open') + ' ' + openBtn('/ai/android', 'Get the Android app')));
    if (A.pdf) more.push(appRow('PdfStudio', '<span class="apsub">Edit and sign PDFs</span>', openBtn('/pdfstudio/', 'Open')));
    if (A.draft) more.push(appRow('DraftStudio', '<span class="apsub">Drafting (CAD)</span>', openBtn('/draft/', 'Open')));
    if (A.math) more.push(appRow('Kids Math', '', openBtn('/math/', 'Open')));
    if (more.length) h += appHead('Other apps') + more.join('');
    if (!h) h = none('Nothing is turned on for this account yet. Ask the site owner.');
    return h;
  }
  // who can open this person's books: the one sentence from /books/keys.js, chosen by what the server reports
  function booksCard() {
    if (!me.apps || !me.apps.books || !window.LDKeys) return '';
    return '<div class="card" id="whoOpens"><h2>Who can open your books</h2><p>' + esc(window.LDKeys.about(me.booksPrivacy, me.booksPrivacyUntil)) + '</p>' +
      (me.ownKey ? '' : '<div class="row"><a class="btn pri sm" href="/books/">Open Ledger Desk to save your recovery code</a></div>') + '</div>';
  }
  function activityBox() {
    if (!activity.length) return '<p class="apnone">Nothing has been reset or changed.</p>';
    return '<table class="t">' + activity.map(function (a) { return '<tr><td><div style="font-size:13px;opacity:.7">' + esc(new Date(a.at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</div>' + esc(a.what) + '</td></tr>'; }).join('') + '</table>';
  }
  function devicesBox() {
    return '<table class="t"><tr><th>Device</th><th>Signed in</th><th></th></tr>' + sessions.map(function (s) { return '<tr><td><b>' + esc(s.device || 'Unknown device') + '</b>' + (s.current ? ' <span class="pill g">This device</span>' : '') + '</td><td>' + when(s.created) + '</td><td style="text-align:right">' + (s.current ? '' : '<button class="btn line sm" data-rev="' + esc(s.id) + '">Sign out</button>') + '</td></tr>'; }).join('') + '</table>' +
      (sessions.length > 1 ? '<div class="row" style="margin-top:14px"><button class="btn danger sm" id="revOthers">Sign out all other devices</button></div>' : '');
  }
  function bind() {
    var $ = function (id) { return document.getElementById(id); }, on = function (id, f) { var e = $(id); if (e) e.onclick = f; };
    on('pSave', async function () {
      var o = $('pOld').value, n = $('pNew').value, n2 = $('pNew2').value; note.pw = ''; note.pw_ok = false;
      if (n !== n2) note.pw = 'The two new passwords are not the same.';
      else if (V.newPasswordProblem(n, me.username)) note.pw = V.newPasswordProblem(n, me.username);
      else {
        $('pSave').disabled = true; $('pSave').textContent = 'Saving…';
        try {
          var dek = await V.unlockWithPassword(me.vault, o).catch(function () { throw new Error('Your current password is not right.'); });
          await api('POST', '/api/password', { old: await V.authFor(me.username, o), auth: await V.authFor(me.username, n), vaultPw: await V.passwordWrap(dek, n) });
          await V.keepKey(me.username, dek); me = await api('GET', '/api/me'); note.pw = 'Password changed. Your other devices were signed out.'; note.pw_ok = true; await load(true);
        } catch (e) { note.pw = e.message; }
      }
      view();
    });
    function tfaCall(body, ok) { return api('POST', '/api/me/2fa', body).then(function (r) { note.tfa = ok || ''; note.tfa_ok = true; note.tfaStep = ''; return r; }, function (e) { note.tfa = e.message; note.tfa_ok = false; }).then(function (r) { return load(true).then(function () { return r; }); }); }
    on('tOff', function () { tfaCall({ action: 'off' }, 'Two-step sign-in is off.'); });
    on('tForget', function () { tfaCall({ action: 'forget' }, 'Trusted devices forgotten.'); });
    on('tCancel', function () { note.tfaStep = ''; note.tfa = ''; view(); });
    on('tAppStart', function () { api('POST', '/api/me/2fa', { action: 'app-start' }).then(function (r) { note.tfaStep = 'app'; note.tfaSecret = r.secret; note.tfaUri = r.uri; note.tfa = ''; view(); }, function (e) { note.tfa = e.message; note.tfa_ok = false; view(); }); });
    on('tAppOk', function () { tfaCall({ action: 'app-confirm', code: $('tCode').value }, 'Two-step sign-in is on (authenticator app).'); });
    on('tEmailStart', function () {
      var to = me.email || prompt('Type the email address that should get your codes:'); if (!to) return;
      api('POST', '/api/me/2fa', { action: 'email-send', email: to }).then(function () { note.tfaStep = 'email'; note.tfaTo = to; note.tfa = ''; view(); }, function (e) { note.tfa = e.message; note.tfa_ok = false; view(); });
    });
    on('tEmailOk', function () { tfaCall({ action: 'email-confirm', code: $('tCode').value }, 'Two-step sign-in is on (email codes).'); });
    app.querySelectorAll('[data-co]').forEach(function (b) { b.onclick = function () { b.disabled = true; try { localStorage.setItem('ld-co', b.dataset.co); } catch (e) { } api('POST', '/api/companies/current', { file: b.dataset.co }).catch(function () { /* just open Ledger Desk */ }).then(function () { location.href = '/books/'; }); }; });
    on('coShow', async function () {
      var pw = $('coPw').value; note.co = ''; note.co_ok = false; if (!pw) { note.co = 'Type your password first.'; return view(); }
      $('coShow').disabled = true; $('coShow').textContent = 'Opening…';
      try {
        var dek = await V.unlockWithPassword(me.vault, pw).catch(function () { throw new Error('That password is not right.'); }), priv = await V.openPrivate(dek, me.priv);
        for (var c of access.books.companies) { if (!c.key || !c.hdr) continue; try { coNames[c.file] = (await V.openHeader(await V.unlockCompanyKey(priv, c.key), c.hdr)).name || ''; } catch (e) { /* leave the generic name */ } }
      } catch (e) { note.co = e.message; }
      view();
    });
    app.querySelectorAll('[data-rev]').forEach(function (b) { b.onclick = function () { api('POST', '/api/sessions/revoke', { id: b.dataset.rev }).then(function () { note.dev = 'That device was signed out.'; note.dev_ok = true; return load(true); }, function (e) { note.dev = e.message; note.dev_ok = false; view(); }); }; });
    on('revOthers', function () { api('POST', '/api/sessions/revoke', { others: true }).then(function () { note.dev = 'All other devices were signed out.'; note.dev_ok = true; return load(true); }); });
  }
  // Owner only: a quick way into the separate TrivediAI Code page (it has no link from the chat on purpose).
  function ownerLinks() {
    var el = document.getElementById('ownerLinks');
    if (!el || !me || !me.admin) return;
    el.innerHTML = '<div class="card ownerbar"><div><h2>TrivediAI Code</h2><p>Ask the Mac AI to change Hotel Desk, Store POS, Ledger Desk, MD\'s IPTV and your other projects. Only you see this.</p></div>' +
      '<a class="btn pri sm" href="/ai/code/">Open TrivediAI Code</a></div>';
  }
  function load(keep) {
    return Promise.all([api('GET', '/api/me/2fa'), api('GET', '/api/sessions'), api('GET', '/api/my-access').catch(function (e) { if (e.status === 401) throw e; return null; }), api('GET', '/api/me/activity').catch(function () { return { activity: [] }; }), api('GET', '/api/bo/me').catch(function () { return null; })]).then(function (r) { tfa = r[0]; sessions = r[1].sessions; access = r[2]; activity = r[3].activity; bo = r[4]; view(); });
  }
  api('GET', '/api/me').then(function (m) {
    if (m.needRecovery) throw Object.assign(new Error('x'), { status: 401 });
    me = m; ownerLinks(); return load();
  }).catch(function (e) {
    if (e.status === 401) { location.replace('/signin?next=' + (location.hash === '#restaurant' || /tab=restaurant/.test(location.search) ? '/account?tab=restaurant' : '/account')); return; }
    app.innerHTML = '<div class="card"><p class="err">' + esc(e.message) + '</p></div>';
  });
})();
