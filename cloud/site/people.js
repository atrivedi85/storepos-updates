/* /account, site owner only: People and logins (Dec 13 2026). The same screen as Ledger Desk > Logins, on the main site, so the owner
   doesn't have to open (and unlock) Ledger Desk: approve or deny sign-ups with their apps, turn apps on or off per person, turn a login
   off or on, send a password reset link or reset two-step sign-in, delete a login. Uses the same server calls (/api/admin/*, cloud/src/ledger.js + accounts.js).
   Hidden for everyone else (the list call answers 403). Invites and invite e-mail settings stay in Ledger Desk > Logins. */
(function () {
  'use strict';
  var box = document.getElementById('people'); if (!box) return;
  var APPS = [['books', 'Ledger Desk'], ['pos', 'Store POS back office'], ['pdf', 'PdfStudio'], ['draft', 'DraftStudio'], ['math', 'Kids Math'], ['hotel', 'Hotel Desk'], ['ai', 'TrivediAI'], ['aimedia', 'Pictures, video and ads'], ['rest', 'Restaurant POS']]   // the TrivediAI box gives chat, coding and desktop helpers; pictures/video/ads are their own box (Dec 21 2026), off for new people;
  var users = null, note = '', ok = true, pick = {}, find = '', busy = false, boPlaces = [], boMem = {};   // Back Office (trivedipos.com/office): the hotels set up there, and who is a manager of which (place id + '|' + user)
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var waitingForCode = 0, otherCopies = 0;
  function api(method, path, body) {
    return fetch(path, { method: method, credentials: 'same-origin', headers: body !== undefined ? { 'x-ld': '1', 'Content-Type': 'application/json' } : { 'x-ld': '1' }, body: body !== undefined ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || 'The server said ' + r.status); e.status = r.status; throw e; } return d; }); });
  }
  var when = function (s) { return s ? new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never'; };
  function load() {
    return Promise.all([api('GET', '/api/bo/me'), api('GET', '/api/bo/members')]).then(function (r) { boPlaces = r[0].places.filter(function (p) { return p.active; }); boMem = {}; r[1].members.forEach(function (m) { boMem[m.place + '|' + m.user] = 1; }); }, function () { boPlaces = []; })
      .then(function () { return api('GET', '/api/admin/users'); }).then(function (d) { users = d.users; waitingForCode = d.waitingForCode || 0; otherCopies = d.otherCopies || 0; view(); }, function (e) { if (e.status === 401 || e.status === 403) { box.innerHTML = ''; return; } note = e.message; ok = false; view(); });
  }
  function say(msg, good) { note = msg; ok = !!good; }
  function boxes(u, waiting) {
    return APPS.map(function (a) {
      var on = waiting ? (pick[u.username] && a[0] in pick[u.username] ? pick[u.username][a[0]] : !!(u.apps || {})[a[0]]) : !!(u.apps || {})[a[0]];
      return '<label><input type="checkbox" data-app="' + a[0] + '" data-u="' + esc(u.username) + '"' + (waiting ? ' data-pick="1"' : '') + (on ? ' checked' : '') + '>' + a[1] + '</label>' +
        '';
    }).join('') + '<div class="p-hint" style="font-size:12px;color:var(--muted);margin:2px 0 6px">Hotel Desk lets this person set up one hotel of their own. It is private: you cannot see its numbers.</div>' + (waiting ? '' : boBoxes(u));
  }
  function boBoxes(u) {   // Back Office is per hotel: one tick box for each hotel set up in Back Office > Setup
    if (!boPlaces.length) return '<div style="font-size:13px;color:var(--muted);margin-top:2px">Back Office: first add a hotel in <a href="/office/#/setup" style="display:inline-block;padding:4px 0">Back Office › Setup</a>, then tick it here.</div>';
    return '<div style="margin-top:2px;padding-top:4px;border-top:1px dashed rgba(128,128,128,.35)"><span style="font-size:13px;opacity:.75;margin-right:8px">Back Office:</span>' + boPlaces.map(function (p) {
      return '<label><input type="checkbox" data-bo="' + p.id + '" data-u="' + esc(u.username) + '"' + (boMem[p.id + '|' + u.username] ? ' checked' : '') + '>' + esc(p.name) + '</label>'; }).join('') + '</div>';
  }
  function view() {
    if (!users) return;
    var waiting = users.filter(function (u) { return u.pending; }), q = find.trim().toLowerCase();
    var list = users.filter(function (u) { return !u.pending && (!q || (u.name + ' ' + u.username + ' ' + (u.email || '')).toLowerCase().indexOf(q) >= 0); });
    var h = '<div class="card" style="margin-bottom:22px" id="peopleCard"><h2>People and logins</h2>' +
      '<p>Everyone who has a Trivedi account. Tick the apps each person can use; it saves as soon as you tick. You are the owner, so you always have every app.</p>' +
      (note ? '<p class="' + (ok ? 'ok' : 'err') + '" role="status">' + esc(note) + '</p>' : '') +
      '<p id="codeCount"><b>' + (waitingForCode ? waitingForCode + (waitingForCode === 1 ? ' person has' : ' people have') + ' not saved a recovery code yet.' : 'Everyone with books has saved a recovery code.') + '</b>' +
      (waitingForCode ? ' Until they do, the website still keeps the old copy of their key. They are asked the next time they open Ledger Desk.' : '') + '</p>' +
      (otherCopies ? '<p id="otherCopies">' + (otherCopies === 1 ? '1 person without books also still has an old copy' : otherCopies + ' people without books also still have an old copy') + ' of their key on the website. They are not asked for a code, so it stays. It can open the keys of stores they belong to.</p>' : '');
    if (waiting.length) {
      h += '<div style="border:2px solid #f59e0b;border-radius:12px;padding:12px 14px;margin:12px 0"><h3 style="margin:0 0 6px">Waiting for your approval (' + waiting.length + ')</h3>' +
        waiting.map(function (u) {
          return '<div style="padding:10px 0;border-top:1px solid rgba(128,128,128,.25)"><b>' + esc(u.name) + '</b> · ' + esc(u.email || u.username) + ' <span style="font-size:13px;opacity:.75">' + (u.emailVerified ? '✓ email confirmed' : 'email not confirmed yet') + '</span>' +
            (u.wants === 'rest' ? '<div style="margin-top:4px"><span class="pill w">Wants: Restaurant POS</span></div>' : '') +   // said on the sign-up page; never ticked by itself
            '<div class="apps-ticks" style="margin:6px 0">' + boxes(u, true) + '</div><div class="row"><button class="btn pri sm" data-approve="' + esc(u.username) + '">Approve</button><button class="btn line sm" data-deny="' + esc(u.username) + '">Deny</button></div></div>';
        }).join('') + '</div>';
    }
    h += '<label class="lbl" for="pplFind">Find a person</label><input class="f" id="pplFind" value="' + esc(find) + '" placeholder="Name or email" autocomplete="off">' +
      '<div style="margin-top:12px"><table class="ppl"><thead><tr><th>Person</th><th>Apps</th><th></th></tr></thead><tbody>' +
      (list.map(function (u) {
        return '<tr><td class="p-who"><b>' + esc(u.name) + '</b>' + (u.admin ? ' <span style="font-size:12px;background:#dbeafe;color:#1e3a8a;border-radius:6px;padding:1px 6px">owner</span>' : '') + (u.disabled ? ' <span style="font-size:12px;background:#fee2e2;color:#991b1b;border-radius:6px;padding:1px 6px">turned off</span>' : '') +
          '<div style="font-size:13px;opacity:.75">' + esc(u.email || u.username) + '</div><div style="font-size:12px;opacity:.6">Last sign-in: ' + esc(when(u.lastLogin)) + (u.companies ? ' · ' + u.companies + ' compan' + (u.companies === 1 ? 'y' : 'ies') : '') + '</div></td>' +
          '<td class="p-apps apps-ticks">' + (u.admin ? '<span style="opacity:.7">All apps</span>' : boxes(u, false)) + '</td>' +
          '<td class="p-acts">' + (u.admin ? '' :
            '<button class="btn line sm" data-reset="' + esc(u.username) + '">Send a reset link</button> ' + (u.tfa ? '<button class="btn line sm" data-tfa="' + esc(u.username) + '">Reset two-step</button> ' : '') +
            '<button class="btn line sm" data-toggle="' + esc(u.username) + '">' + (u.disabled ? 'Turn on' : 'Turn off') + '</button> <button class="btn danger sm" data-del="' + esc(u.username) + '">Delete</button>') + '</td></tr>';
      }).join('') || '<tr><td colspan="3">Nobody matches.</td></tr>') +
      '</tbody></table></div><p style="font-size:14px;opacity:.8">To invite someone by email, they can simply sign up at trivedipos.com and show up above for approval. Invite links and the invite email settings are still in Ledger Desk › Logins.</p></div>';
    var hadFocus = document.activeElement && document.activeElement.id === 'pplFind', pos = hadFocus ? document.activeElement.selectionStart : 0;
    box.innerHTML = h;
    var f = document.getElementById('pplFind'); f.oninput = function () { find = f.value; view(); };
    if (hadFocus) { f.focus(); try { f.setSelectionRange(pos, pos); } catch (e) { /* ok */ } }
    wire();
  }
  var byU = function (n) { return users.filter(function (u) { return u.username === n; })[0] || {}; };
  function act(p, then) { if (busy) return; busy = true; p.then(function (msg) { say(msg, true); }, function (e) { say(e.message, false); }).then(function () { busy = false; document.dispatchEvent(new CustomEvent('rest-changed', { detail: { from: 'people' } })); return load(); }).then(then); }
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
      b.onclick = function () { var u = byU(b.dataset.tfa); if (!confirm('Reset two-step sign-in for ' + u.name + '? They sign in once with just their password, then set it up again. They get an e-mail about it now, and their books stay locked until they confirm with their password.')) return;
        act(api('POST', '/api/admin/2fa-reset', { username: u.username }).then(function () { return 'Two-step sign-in reset for ' + u.name + '.'; })); };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-reset]'), function (b) {
      b.onclick = function () {
        var u = byU(b.dataset.reset), to = u.email || (u.username.indexOf('@') >= 0 ? u.username : '');
        if (!to) { say(u.name + ' has no e-mail address, so a link cannot be sent. They can add one in My account while signed in. A store staff login with no books can be deleted and invited again.', false); return view(); }
        if (!confirm('Send ' + u.name + ' a password reset link?\n\nIt goes to ' + to + ', their own e-mail. It works for 30 minutes, one time. You do not see the link or their password.')) return;
        act(api('POST', '/api/admin/reset-link', { username: u.username }).then(function () { return 'Reset link sent to ' + to + '.'; }));
      };
    });
  }
  api('GET', '/api/me').then(function (m) { if (m.admin) load(); }, function () { /* signed out: show nothing */ });   // only the owner may ask for this list
  document.addEventListener('rest-changed', function (e) { if (users && e.detail && e.detail.from === 'admin') load(); });   // Restaurant POS turned on in restadmin.js: show the new tick here too
  function jump() { if (location.hash === '#people') setTimeout(function () { var el = document.getElementById('peopleCard'); if (el) { el.scrollIntoView(); window.scrollBy(0, -90); } }, 600); }
  jump(); window.addEventListener('hashchange', jump);
})();
