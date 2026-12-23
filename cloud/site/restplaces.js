/* /account, tab "Restaurant POS": my restaurants (Restaurant Desk, Dec 23 2026). Shown to people with Restaurant POS turned on, to people who
   were added to a restaurant, and to anyone who opened /account#restaurant on purpose. rdkeys.js makes the tab; this tells it with "rest-tab".
   The first restaurant is on at once; each further one waits for the owner of the website. Server: cloud/src/rest.js (/api/rest/...). */
(function () {
  'use strict';
  var box = document.getElementById('restPlaces'), R = window.RestWeb; if (!box || !R) return;
  var esc = R.esc, api = R.api, me = null, note = null, open = {}, members = {}, draft = {}, busy = false;
  var ROLE = { owner: 'Owner', manager: 'Manager', reports: 'Reports only' };
  function tab() { var d = { has: !!(me && (me.on || me.places.length || /restaurant/.test(location.hash + location.search))) }; document.dispatchEvent(new CustomEvent('rest-tab', { detail: d })); return d.has; }
  function load() { return api('GET', '/api/rest/me').then(function (d) { me = d; me.places = d.places || []; view(); }); }

  function pcLine(p) {
    if (p.status === 'pending') return '<p>The owner of trivedipos.com has to approve this restaurant. You get an e-mail when it is decided.</p>';
    if (p.status === 'denied') return '<p>This restaurant was not approved.</p>';
    if (p.status === 'off') return '<p>The owner of trivedipos.com turned this restaurant off. Nothing was deleted: orders and sales are still on the restaurant\'s PC.</p>';
    if (p.role === 'reports') return '<p>You can see its sales in the back office.</p>';   // PC status is for the owner and managers
    if (!p.linked) return '<p><span class="dot"></span>No PC connected yet.' + (p.role === 'owner' ? ' Install Restaurant Desk on the counter PC and press Connect in it.' : '') + '</p>';
    var fresh = p.seen && Date.now() - new Date(p.seen).getTime() < 45 * 60000;   // the PC says hello every 15 minutes
    return '<p><span class="dot ' + (fresh ? 'g' : 'w') + '"></span>PC connected' + (p.devName ? ': <b style="color:var(--ink)">' + esc(p.devName) + '</b>' : '') + ' · last seen ' + esc(R.ago(p.seen)) + (p.ver ? ' · version ' + esc(p.ver) : '') + '</p>';
  }
  function memberBox(p) {
    var list = members[p.id];
    return '<div class="rsub"><h4>People who can see it</h4><p>A manager sees the sales and whether the PC is connected. "Reports only" sees the sales. They need their own Trivedi account.</p>' +
      (list ? list.map(function (m) {
        return '<div class="rmem"><div><b>' + esc(m.name || m.user) + '</b>' + (m.email ? '<small>' + esc(m.email) + '</small>' : '') + '</div><span class="pill">' + esc(ROLE[m.role] || m.role) + '</span>' +
          (m.role === 'owner' ? '' : '<button class="btn line sm" type="button" data-unmem="' + esc(m.user) + '" data-p="' + esc(p.id) + '" aria-label="Remove ' + esc(m.name || m.user) + '">Remove</button>') + '</div>'; }).join('') : '<p>Loading…</p>') +
      '<form class="rform" data-addmem="' + esc(p.id) + '"><label class="lbl" for="me_' + p.id + '">Their e-mail</label><input class="f" id="me_' + p.id + '" type="email" autocomplete="off" autocapitalize="off" maxlength="100" value="' + esc(draft['m' + p.id] || '') + '" placeholder="name@example.com">' +
      '<label class="lbl" for="mr_' + p.id + '">What they can see</label><select class="f" id="mr_' + p.id + '"><option value="manager">Manager: sales and PC status</option><option value="reports"' + (draft['r' + p.id] === 'reports' ? ' selected' : '') + '>Reports only: sales</option></select>' +
      '<div class="row"><button class="btn pri sm" type="submit">Add this person</button></div></form></div>';
  }
  function card(p) {
    var own = p.role === 'owner', o = open[p.id], b = [], name = esc(p.name);
    if (own && (p.status === 'active' || p.status === 'pending')) b.push('<button class="btn line sm" type="button" data-open="name" data-p="' + esc(p.id) + '" aria-expanded="' + (o === 'name') + '" aria-label="Rename ' + name + '">Rename</button>');
    if (own && p.status === 'active') b.push('<button class="btn line sm" type="button" data-open="people" data-p="' + esc(p.id) + '" aria-expanded="' + (o === 'people') + '" aria-label="People who can see ' + name + '">People</button>');
    if (own && p.linked && p.status === 'active') b.push('<button class="btn line sm" type="button" data-unlink="' + esc(p.id) + '" aria-label="Disconnect the PC of ' + name + '">Disconnect the PC</button>');
    if (own && (p.status === 'pending' || p.status === 'denied' || (p.status === 'active' && !p.linked))) b.push('<button class="btn danger sm" type="button" data-remove="' + esc(p.id) + '" aria-label="Remove ' + name + '">Remove</button>');
    return '<div class="rplace' + (p.status === 'pending' ? ' wait' : '') + '" data-place="' + esc(p.id) + '"><h3>' + name + ' ' + R.pill(p.status) + (own ? '' : ' <span class="pill">' + esc(ROLE[p.role] || p.role) + '</span>') + '</h3>' + pcLine(p) +
      (b.length ? '<div class="row">' + b.join('') + '</div>' : '') +
      (own && o === 'name' ? '<form class="rsub rform" data-rename="' + esc(p.id) + '"><label class="lbl" for="rn_' + p.id + '" style="margin-top:0">Name of the restaurant</label><input class="f" id="rn_' + p.id + '" maxlength="60" autocomplete="off" value="' + esc(draft['n' + p.id] != null ? draft['n' + p.id] : p.name) + '"><div class="row"><button class="btn pri sm" type="submit">Save the name</button><button class="btn line sm" type="button" data-open="name" data-p="' + esc(p.id) + '">Cancel</button></div></form>' : '') +
      (own && o === 'people' ? memberBox(p) : '') + '</div>';
  }
  function addBox() {
    if (!me.on) return '';
    var waiting = me.places.filter(function (p) { return p.role === 'owner' && p.status === 'pending'; }).length;
    if (me.canAdd === 'yes') return '<form class="radd rform" id="rpAdd"><h3>Add my restaurant</h3><p>Your first restaurant is ready to use right away.</p><label class="lbl" for="rpName">Name of the restaurant</label><input class="f" id="rpName" maxlength="60" autocomplete="organization" placeholder="Main Street Grill" value="' + esc(draft.name || '') + '"><div class="row"><button class="btn pri" type="submit">Add my restaurant</button></div></form>';
    if (me.canAdd === 'ask') return '<form class="radd rform" id="rpAdd"><h3>Ask for another restaurant</h3><p>The owner of trivedipos.com approves each further restaurant. You get an e-mail when it is decided.</p><label class="lbl" for="rpName">Name of the restaurant</label><input class="f" id="rpName" maxlength="60" autocomplete="off" placeholder="Second location" value="' + esc(draft.name || '') + '">' +
      '<label class="lbl" for="rpNote">Short note for the owner (you can leave this empty)</label><input class="f" id="rpNote" maxlength="200" autocomplete="off" placeholder="Where it is and when it opens" value="' + esc(draft.note || '') + '"><div class="row"><button class="btn pri" type="submit">Ask for this restaurant</button></div></form>';
    return '<div class="radd"><p>' + (waiting ? 'You have ' + waiting + ' restaurant' + (waiting === 1 ? '' : 's') + ' waiting for approval. You can ask for another one after that.' : 'You cannot add another restaurant right now.') + '</p></div>';
  }
  function view() {
    if (!tab()) { box.innerHTML = ''; return; }
    if (!me.on && !me.places.length) return R.askCard(box, me);   // only for someone who opened /account#restaurant on purpose
    var live = me.places.some(function (p) { return p.status === 'active'; });
    box.innerHTML = '<div class="card rcard" style="margin-top:22px" id="restPlacesCard"><h2>My restaurants</h2><p>Each restaurant has one counter PC with Restaurant Desk on it. Everything here is separate from Store POS.</p>' +
      '<div class="row">' + (live ? '<a class="btn pri" href="/restaurant/office/">Open the back office</a>' : '') + '<a class="btn line" href="/restaurant/download">Download</a></div>' +
      R.note(note) + me.places.map(card).join('') + addBox() + '</div>';
    wire();
  }
  function act(p, okText) {
    if (busy) return; busy = true;
    return p.then(function (d) { note = { ok: true, text: typeof okText === 'function' ? okText(d) : okText }; return load(); }).catch(function (e) { note = { text: e.message }; view(); }).then(function () { busy = false; R.focusNote(box); });
  }
  var by = function (id) { return me.places.filter(function (p) { return p.id === id; })[0] || {}; };
  function loadMembers(id) { return api('GET', '/api/rest/members?place=' + encodeURIComponent(id)).then(function (d) { members[id] = d.members || []; }); }
  function wire() {
    R.each(box, '[data-open]', function (b) { b.onclick = function () {
      var id = b.dataset.p, k = b.dataset.open, on = open[id] !== k; open = {}; if (on) open[id] = k; delete draft['n' + id]; note = null; view();
      var f = on ? document.getElementById((k === 'name' ? 'rn_' : 'me_') + id) : box.querySelector('[data-open="' + k + '"][data-p="' + id + '"]'); if (f) f.focus();
      if (on && k === 'people') loadMembers(id).then(function () { draft['m' + id] = (document.getElementById('me_' + id) || {}).value || ''; view(); var n = document.getElementById('me_' + id); if (n) n.focus(); }, function (e) { note = { text: e.message }; open = {}; view(); R.focusNote(box); });
    }; });
    R.each(box, '[data-rename]', function (f) { f.onsubmit = function (e) { e.preventDefault(); var id = f.dataset.rename, name = f.querySelector('input').value.trim(); draft['n' + id] = name; if (!name) { note = { text: 'Type a name for the restaurant.' }; view(); return R.focusNote(box); }
      act(api('POST', '/api/rest/place/rename', { id: id, name: name }).then(function () { open = {}; delete draft['n' + id]; }), 'The name is now ' + name + '.'); }; });
    R.each(box, '[data-unlink]', function (b) { b.onclick = function () { var p = by(b.dataset.unlink);
      if (!confirm('Disconnect the PC of ' + p.name + '?\n\nIts orders and sales stay on the PC. Restaurant Desk on that PC stops taking new orders after 3 days unless it is connected again. Open orders can still be paid.')) return;
      act(api('POST', '/api/rest/place/unlink', { id: p.id }), 'The PC of ' + p.name + ' is disconnected.'); }; });
    R.each(box, '[data-remove]', function (b) { b.onclick = function () { var p = by(b.dataset.remove);
      if (!confirm((p.status === 'pending' ? 'Take back your request for ' : 'Remove ') + p.name + '? This cannot be undone.')) return;
      act(api('POST', '/api/rest/place/remove', { id: p.id }), p.name + ' was removed.'); }; });
    R.each(box, '[data-addmem]', function (f) { f.onsubmit = function (e) { e.preventDefault(); var id = f.dataset.addmem, email = f.querySelector('input').value.trim(), role = f.querySelector('select').value; draft['m' + id] = email; draft['r' + id] = role;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { note = { text: 'Type their full e-mail address.' }; view(); return R.focusNote(box); }
      act(api('POST', '/api/rest/member', { place: id, email: email, role: role }).then(function () { delete draft['m' + id]; delete draft['r' + id]; return loadMembers(id); }), email + ' can now see ' + by(id).name + '.'); }; });
    R.each(box, '[data-unmem]', function (b) { b.onclick = function () { var id = b.dataset.p, u = b.dataset.unmem, m = (members[id] || []).filter(function (x) { return x.user === u; })[0] || {}, who = m.name || u;
      if (!confirm('Remove ' + who + '? They stop seeing ' + by(id).name + ' at once.')) return;
      act(api('POST', '/api/rest/member', { place: id, user: u, remove: true }).then(function () { return loadMembers(id); }), who + ' was removed.'); }; });
    var add = document.getElementById('rpAdd');
    if (add) add.onsubmit = function (e) { e.preventDefault(); var n = document.getElementById('rpName').value.trim(), t = document.getElementById('rpNote'); draft.name = n; draft.note = t ? t.value.trim() : '';
      if (!n) { note = { text: 'Type the name of the restaurant.' }; view(); return R.focusNote(box); }
      act(api('POST', '/api/rest/place', { name: n, note: draft.note || undefined }).then(function (d) { draft = {}; return d; }), function (d) { return d.status === 'pending' ? 'Your request for ' + n + ' was sent. It is waiting for approval.' : n + ' is ready. Next: download Restaurant Desk and connect the PC.'; }); };
  }
  function start() { load().catch(function () { /* not signed in, or the server part is not there yet: show nothing */ }); }
  start();
  document.addEventListener('rest-changed', start);   // the site owner decided something in restadmin.js or People and logins
  window.addEventListener('hashchange', function () { if (me) view(); });
})();
