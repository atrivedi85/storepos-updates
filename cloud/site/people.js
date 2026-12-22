/* /account, site owner only: People and logins (Dec 13 2026). The same screen as Ledger Desk > Logins, on the main site, so the owner
   doesn't have to open (and unlock) Ledger Desk: approve or deny sign-ups with their apps, turn apps on or off per person, turn a login
   off or on, reset a password or two-step sign-in, delete a login. Uses the same server calls (/api/admin/*, cloud/src/ledger.js + accounts.js).
   Hidden for everyone else (the list call answers 403). Invites and invite e-mail settings stay in Ledger Desk > Logins. */
(function () {
  'use strict';
  var box = document.getElementById('people'); if (!box) return;
  var APPS = [['books', 'Ledger Desk'], ['pos', 'Store POS back office'], ['pdf', 'PdfStudio'], ['draft', 'DraftStudio'], ['math', 'Kids Math'], ['hotel', 'Hotel Desk'], ['fly', 'FlyFast'], ['ai', 'TrivediAI'], ['aimedia', 'Pictures, video and ads (TrivediAI)']]   // the TrivediAI box gives chat, coding and desktop helpers; pictures/video/ads are their own box (Dec 21 2026), off for new people;
  var users = null, note = '', ok = true, pick = {}, find = '', busy = false, boPlaces = [], boMem = {};   // Back Office (trivedipos.com/office): the hotels set up there, and who is a manager of which (place id + '|' + user)
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function api(method, path, body) {
    return fetch(path, { method: method, credentials: 'same-origin', headers: body !== undefined ? { 'x-ld': '1', 'Content-Type': 'application/json' } : { 'x-ld': '1' }, body: body !== undefined ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || 'The server said ' + r.status); e.status = r.status; throw e; } return d; }); });
  }
  var when = function (s) { return s ? new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never'; };
  function load() {
    return Promise.all([api('GET', '/api/bo/me'), api('GET', '/api/bo/members')]).then(function (r) { boPlaces = r[0].places.filter(function (p) { return p.active; }); boMem = {}; r[1].members.forEach(function (m) { boMem[m.place + '|' + m.user] = 1; }); }, function () { boPlaces = []; })
      .then(function () { return api('GET', '/api/admin/users'); }).then(function (d) { users = d.users; view(); }, function (e) { if (e.status === 401 || e.status === 403) { box.innerHTML = ''; return; } note = e.message; ok = false; view(); });
  }
  function say(msg, good) { note = msg; ok = !!good; }
  var TD = 'padding:8px;vertical-align:top;border-top:1px solid rgba(128,128,128,.25)';
  function boxes(u, waiting) {
    return APPS.map(function (a) {
      var on = waiting ? (pick[u.username] && a[0] in pick[u.username] ? pick[u.username][a[0]] : !!(u.apps || {})[a[0]]) : !!(u.apps || {})[a[0]];
      return '<label style="display:inline-flex;align-items:center;gap:4px;margin:0 12px 4px 0;white-space:nowrap;font-size:14px"><input type="checkbox" data-app="' + a[0] + '" data-u="' + esc(u.username) + '"' + (waiting ? ' data-pick="1"' : '') + (on ? ' checked' : '') + '>' + a[1] + '</label>';
    }).join('') + (waiting ? '' : boBoxes(u));
  }
  function boBoxes(u) {   // Back Office is per hotel: one tick box for each hotel set up in Back Office > Setup
    var L = 'display:inline-flex;align-items:center;gap:4px;margin:0 12px 4px 0;white-space:nowrap;font-size:14px';
    if (!boPlaces.length) return '<div style="font-size:13px;opacity:.7;margin-top:2px">Back Office: first add a hotel in <a href="/office/#/setup">Back Office › Setup</a>, then tick it here.</div>';
    return '<div style="margin-top:2px;padding-top:4px;border-top:1px dashed rgba(128,128,128,.35)"><span style="font-size:13px;opacity:.75;margin-right:8px">Back Office:</span>' + boPlaces.map(function (p) {
      return '<label style="' + L + '"><input type="checkbox" data-bo="' + p.id + '" data-u="' + esc(u.username) + '"' + (boMem[p.id + '|' + u.username] ? ' checked' : '') + '>' + esc(p.name) + '</label>'; }).join('') + '</div>';
  }
  function view() {
    if (!users) return;
    var waiting = users.filter(function (u) { return u.pending; }), q = find.trim().toLowerCase();
    var list = users.filter(function (u) { return !u.pending && (!q || (u.name + ' ' + u.username + ' ' + (u.email || '')).toLowerCase().indexOf(q) >= 0); });
    var h = '<div class="card" style="margin-bottom:22px" id="peopleCard"><h2>People and logins</h2>' +
      '<p>Everyone who has a Trivedi account. Tick the apps each person can use; it saves as soon as you tick. You are the owner, so you always have every app.</p>' +
      (note ? '<p class="' + (ok ? 'ok' : 'err') + '" role="status">' + esc(note) + '</p>' : '');
    if (waiting.length) {
      h += '<div style="border:2px solid #f59e0b;border-radius:12px;padding:12px 14px;margin:12px 0"><h3 style="margin:0 0 6px">Waiting for your approval (' + waiting.length + ')</h3>' +
        waiting.map(function (u) {
          return '<div style="padding:10px 0;border-top:1px solid rgba(128,128,128,.25)"><b>' + esc(u.name) + '</b> · ' + esc(u.email || u.username) + ' <span style="font-size:13px;opacity:.75">' + (u.emailVerified ? '✓ email confirmed' : 'email not confirmed yet') + '</span>' +
            '<div style="margin:6px 0">' + boxes(u, true) + '</div><div class="row"><button class="btn pri sm" data-approve="' + esc(u.username) + '">Approve</button><button class="btn line sm" data-deny="' + esc(u.username) + '">Deny</button></div></div>';
        }).join('') + '</div>';
    }
    h += '<label class="lbl" for="pplFind">Find a person</label><input class="f" id="pplFind" value="' + esc(find) + '" placeholder="Name or email" autocomplete="off">' +
      '<div style="overflow-x:auto;margin-top:12px"><table style="width:100%;border-collapse:collapse;font-size:15px"><thead><tr style="text-align:left"><th style="padding:6px 8px">Person</th><th style="padding:6px 8px">Apps</th><th style="padding:6px 8px"></th></tr></thead><tbody>' +
      (list.map(function (u) {
        return '<tr><td style="' + TD + ';min-width:200px"><b>' + esc(u.name) + '</b>' + (u.admin ? ' <span style="font-size:12px;background:#dbeafe;color:#1e3a8a;border-radius:6px;padding:1px 6px">owner</span>' : '') + (u.disabled ? ' <span style="font-size:12px;background:#fee2e2;color:#991b1b;border-radius:6px;padding:1px 6px">turned off</span>' : '') +
          '<div style="font-size:13px;opacity:.75">' + esc(u.email || u.username) + '</div><div style="font-size:12px;opacity:.6">Last sign-in: ' + esc(when(u.lastLogin)) + (u.companies ? ' · ' + u.companies + ' compan' + (u.companies === 1 ? 'y' : 'ies') : '') + '</div></td>' +
          '<td style="' + TD + '">' + (u.admin ? '<span style="opacity:.7">All apps</span>' : boxes(u, false)) + '</td>' +
          '<td style="' + TD + ';white-space:nowrap;text-align:right">' + (u.admin ? '' :
            '<button class="btn line sm" data-reset="' + esc(u.username) + '">Reset password</button> ' + (u.tfa ? '<button class="btn line sm" data-tfa="' + esc(u.username) + '">Reset two-step</button> ' : '') +
            '<button class="btn line sm" data-toggle="' + esc(u.username) + '">' + (u.disabled ? 'Turn on' : 'Turn off') + '</button> <button class="btn line sm" style="color:#b91c1c" data-del="' + esc(u.username) + '">Delete</button>') + '</td></tr>';
      }).join('') || '<tr><td colspan="3" style="' + TD + '">Nobody matches.</td></tr>') +
      '</tbody></table></div><p style="font-size:14px;opacity:.8">To invite someone by email, they can simply sign up at trivedipos.com and show up above for approval. Invite links and the invite email settings are still in Ledger Desk › Logins.</p></div>';
    var hadFocus = document.activeElement && document.activeElement.id === 'pplFind', pos = hadFocus ? document.activeElement.selectionStart : 0;
    box.innerHTML = h;
    var f = document.getElementById('pplFind'); f.oninput = function () { find = f.value; view(); };
    if (hadFocus) { f.focus(); try { f.setSelectionRange(pos, pos); } catch (e) { /* ok */ } }
    wire();
  }
  var byU = function (n) { return users.filter(function (u) { return u.username === n; })[0] || {}; };
  function act(p, then) { if (busy) return; busy = true; p.then(function (msg) { say(msg, true); }, function (e) { say(e.message, false); }).then(function () { busy = false; return load(); }).then(then); }
  function wire() {
    Array.prototype.forEach.call(box.querySelectorAll('input[data-app]'), function (c) {
      c.onchange = function () {
        var n = c.dataset.u, k = c.dataset.app, on = c.checked, name = APPS.filter(function (a) { return a[0] === k; })[0][1];
        var other = k === 'aimedia' && on ? 'ai' : k === 'ai' && !on ? 'aimedia' : '';   // pictures need TrivediAI; TrivediAI off takes pictures with it
        var oc = other && box.querySelector('input[data-app="' + other + '"][data-u="' + n.replace(/"/g, '\\"') + '"]');
        if (c.dataset.pick) { (pick[n] = pick[n] || {})[k] = on; if (oc) { oc.checked = on; pick[n][other] = on; } return; }
        var o = {}; o[k] = on; if (oc && oc.checked !== on) o[other] = on;
        act(api('POST', '/api/admin/apps', { username: n, apps: o }).then(function () { return name + (on ? ' turned on for ' : ' turned off for ') + byU(n).name + '.'; }));
      };
    });
    Array.prototype.forEach.call(box.querySelectorAll('input[data-bo]'), function (c) {
      c.onchange = function () { var n = c.dataset.u, id = Number(c.dataset.bo), on = c.checked, pl = boPlaces.filter(function (p) { return p.id === id; })[0] || {};
        act(api('POST', '/api/bo/member', { place: id, user: n, remove: !on }).then(function () { return 'Back Office for ' + pl.name + (on ? ' turned on for ' : ' turned off for ') + byU(n).name + '.'; })); };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-approve]'), function (b) {
      b.onclick = function () { var n = b.dataset.approve, apps = {}; Array.prototype.forEach.call(box.querySelectorAll('input[data-pick][data-u="' + n.replace(/"/g, '\\"') + '"]'), function (c) { apps[c.dataset.app] = c.checked; });
        act(api('POST', '/api/admin/approve', { username: n, apps: apps }).then(function () { delete pick[n]; return 'Approved ' + n + '. They got an email saying they can sign in.'; })); };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-deny]'), function (b) {
      b.onclick = function () { var n = b.dataset.deny; if (!confirm('Deny ' + n + '? Their sign-up is removed. They can sign up again later.')) return; act(api('POST', '/api/admin/deny', { username: n }).then(function () { return 'Sign-up denied: ' + n; })); };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-toggle]'), function (b) {
      b.onclick = function () { var u = byU(b.dataset.toggle); if (!u.disabled && !confirm('Turn off ' + u.name + '\'s login? They won\'t be able to sign in. Nothing is deleted, and you can turn it back on any time.')) return;
        act(api('POST', '/api/admin/disable', { username: u.username, disabled: !u.disabled }).then(function () { return (u.disabled ? 'Login turned on for ' : 'Login turned off for ') + u.name + '.'; })); };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-del]'), function (b) {
      b.onclick = function () { var u = byU(b.dataset.del);
        if (u.companies) { alert(u.name + ' owns ' + u.companies + ' compan' + (u.companies === 1 ? 'y' : 'ies') + ' of books in Ledger Desk. Deleting the login would lose those books, so use "Turn off" instead.'); return; }
        if (!confirm('Delete ' + u.name + '\'s login for good? They are signed out everywhere and removed from every company and store shared with them. This can\'t be undone. To stop someone for now, use "Turn off" instead.')) return;
        act(api('POST', '/api/admin/delete', { username: u.username }).then(function () { return 'Login deleted: ' + u.name; })); };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-tfa]'), function (b) {
      b.onclick = function () { var u = byU(b.dataset.tfa); if (!confirm('Reset two-step sign-in for ' + u.name + '? They sign in once with just their password, then set it up again.')) return;
        act(api('POST', '/api/admin/2fa-reset', { username: u.username }).then(function () { return 'Two-step sign-in reset for ' + u.name + '.'; })); };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-reset]'), function (b) {
      b.onclick = function () {
        var u = byU(b.dataset.reset), c = 'abcdefghjkmnpqrstuvwxyz23456789', a = new Uint32Array(12), s = ''; crypto.getRandomValues(a); a.forEach(function (v) { s += c[v % c.length]; });
        var who = u.name + ' (' + (u.email || u.username) + ')';
        var pw = prompt('Temporary password for ' + who + ' (at least 10 characters).\nThey sign in with: ' + (u.email || u.username) + '\nTell it to them; they choose their own password right after signing in.', s.slice(0, 6) + '-' + s.slice(6));
        if (pw === null) return; if (pw.length < 10) { say('Use at least 10 characters for the temporary password.', false); return view(); }
        if (!window.LDVault) { say('Reload the page and try again.', false); return view(); }
        act(window.LDVault.authFor(u.username, pw).then(function (auth) { return api('POST', '/api/admin/reset', { username: u.username, auth: auth }); }).then(function (r) { return 'Password reset for ' + who + '. They sign in as ' + (u.email || u.username) + ' with the temporary password: ' + pw; }));
      };
    });
  }
  load();
  function jump() { if (location.hash === '#people') setTimeout(function () { var el = document.getElementById('peopleCard'); if (el) { el.scrollIntoView(); window.scrollBy(0, -90); } }, 600); }
  jump(); window.addEventListener('hashchange', jump);
})();
