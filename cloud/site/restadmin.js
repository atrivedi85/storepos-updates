/* /account, tab "Restaurant POS", site owner only (Dec 23 2026): who asks for the product, restaurants waiting for approval, and all restaurants.
   No sales numbers here: the owner of the website sees only name, owner and PC status. Server: cloud/src/rest.js (/api/rest/admin...). */
(function () {
  'use strict';
  var box = document.getElementById('restAdmin'), R = window.RestWeb; if (!box || !R) return;
  var esc = R.esc, api = R.api, data = null, note = null, busy = false, find = '';
  function load() { return api('GET', '/api/rest/admin').then(function (d) { data = { asks: d.asks || [], pending: d.pending || [], places: d.places || [] }; view(); document.dispatchEvent(new CustomEvent('rest-tab', { detail: { waiting: data.asks.length + data.pending.length } })); }); }
  var who = function (name, id) { return esc(name || id) + (name && id && name !== id ? ' <span style="color:var(--muted);font-weight:500">(' + esc(id) + ')</span>' : ''); };
  var settled = function () { var w = data.pending.map(function (p) { return p.id; }); return data.places.filter(function (p) { return p.status !== 'pending' && w.indexOf(p.id) < 0; }); };   // everything that is not in the waiting list above
  function rows() {
    var q = find.trim().toLowerCase(), list = settled().filter(function (p) { return (!q || (p.name + ' ' + p.owner + ' ' + (p.ownerName || '')).toLowerCase().indexOf(q) >= 0); });
    return list.map(function (p) {
      return '<tr><td class="p-who"><b>' + esc(p.name) + '</b> ' + R.pill(p.status) + '<div style="font-size:13px;color:var(--muted)">' + who(p.ownerName, p.owner) + '</div></td>' +
        '<td>' + R.dot(p) + (p.linked ? 'PC connected · last seen ' + esc(R.ago(p.seen)) + (p.ver ? ' · version ' + esc(p.ver) : '') : 'No PC connected') + '</td>' +
        '<td class="p-acts">' + (p.status === 'denied' ? '<button class="btn line sm" type="button" data-st="yes" data-id="' + esc(p.id) + '" aria-label="Approve ' + esc(p.name) + '">Approve</button>' : p.status === 'active' ? '<button class="btn line sm" type="button" data-st="off" data-id="' + esc(p.id) + '" aria-label="Turn off ' + esc(p.name) + '">Turn off</button>' : '<button class="btn line sm" type="button" data-st="active" data-id="' + esc(p.id) + '" aria-label="Turn on ' + esc(p.name) + '">Turn on</button>') + '</td></tr>'; }).join('') || '<tr><td colspan="3">' + (q ? 'Nothing matches.' : 'No restaurants yet.') + '</td></tr>';
  }
  function view() {
    var n = settled().length;
    box.innerHTML = '<div class="card rcard" style="margin-top:22px" id="restAdminCard"><h2>Restaurant POS</h2><p>Only you, the owner, see this box. You see each restaurant\'s name and PC, not its sales.</p>' + R.note(note) +
      (data.asks.length ? '<h3 style="margin:18px 0 0;font-size:17px">People asking for Restaurant POS (' + data.asks.length + ')</h3>' + data.asks.map(function (a) {
        return '<div class="rmem"><div><b>' + esc(a.name || a.user) + '</b><small>' + esc(a.email || a.user) + (a.at ? ' · asked ' + esc(R.ago(a.at)) : '') + '</small></div><button class="btn pri sm" type="button" data-ask="' + esc(a.user) + '" aria-label="Turn on Restaurant POS for ' + esc(a.name || a.user) + '">Turn on</button></div>'; }).join('') : '') +
      (data.pending.length ? '<h3 style="margin:20px 0 0;font-size:17px">Restaurants waiting for approval (' + data.pending.length + ')</h3>' + data.pending.map(function (p) {
        return '<div class="rplace wait"><h3>' + esc(p.name) + '</h3><p>' + who(p.ownerName, p.owner) + (p.created ? ' · asked ' + esc(R.ago(p.created)) : '') + '</p>' + (p.note ? '<p style="color:var(--ink)">"' + esc(p.note) + '"</p>' : '') +
          '<div class="row"><button class="btn pri sm" type="button" data-ok="1" data-id="' + esc(p.id) + '" aria-label="Approve ' + esc(p.name) + '">Approve</button><button class="btn line sm" type="button" data-ok="" data-id="' + esc(p.id) + '" aria-label="Deny ' + esc(p.name) + '">Deny</button></div></div>'; }).join('') : '') +
      (!data.asks.length && !data.pending.length ? '<p>Nobody is waiting.</p>' : '') +
      '<h3 style="margin:22px 0 6px;font-size:17px">All restaurants (' + n + ')</h3>' + (n > 8 ? '<label class="lbl" for="raFind" style="margin-top:0">Find a restaurant or person</label><input class="f" id="raFind" autocomplete="off" value="' + esc(find) + '">' : '') +
      '<table class="ppl rtable"><thead><tr><th>Restaurant</th><th>PC</th><th></th></tr></thead><tbody id="raRows">' + rows() + '</tbody></table></div>';
    var f = document.getElementById('raFind'); if (f) f.oninput = function () { find = f.value; document.getElementById('raRows').innerHTML = rows(); wireRows(); };
    wire(); wireRows();
  }
  var by = function (id) { return data.pending.concat(data.places).filter(function (p) { return p.id === id; })[0] || {}; };
  function act(p, text) {
    if (busy) return; busy = true;
    p.then(function () { note = null; return load().then(function () { note = { ok: true, text: typeof text === 'function' ? text() : text }; view(); document.dispatchEvent(new CustomEvent('rest-changed', { detail: { from: 'admin' } })); }); }).catch(function (e) { note = { text: e.message }; view(); }).then(function () { busy = false; R.focusNote(box); });
  }
  function wire() {
    R.each(box, '[data-ask]', function (b) { b.onclick = function () { var u = b.dataset.ask, a = data.asks.filter(function (x) { return x.user === u; })[0] || {}; act(api('POST', '/api/admin/apps', { username: u, apps: { rest: true } }), 'Restaurant POS is turned on for ' + (a.name || u) + '.'); }; });
    R.each(box, '[data-ok]', function (b) { b.onclick = function () { var p = by(b.dataset.id), ok = !!b.dataset.ok; if (!ok && !confirm('Deny ' + p.name + '? ' + (p.ownerName || p.owner) + ' gets an e-mail about it.')) return; act(api('POST', '/api/rest/admin/decide', { id: p.id, ok: ok }), p.name + (ok ? ' is approved.' : ' was not approved.')); }; });
  }
  function wireRows() {
    R.each(box, '[data-st]', function (b) { b.onclick = function () { var p = by(b.dataset.id), st = b.dataset.st;
      if (st === 'off' && !confirm('Turn off ' + p.name + '?\n\nIts PC shows a notice and stops taking new orders after 3 days. Open orders can still be paid and nothing is deleted. You can turn it back on any time.')) return;
      if (st === 'yes') return act(api('POST', '/api/rest/admin/decide', { id: p.id, ok: true }), p.name + ' is approved.');
      act(api('POST', '/api/rest/admin/status', { id: p.id, status: st }), function () { return st === 'off' ? p.name + ' is turned off.' : by(p.id).status === 'off' ? p.name + ' is still off, because Restaurant POS or the login of ' + (p.ownerName || p.owner) + ' is turned off. Turn that on under People and logins.' : p.name + ' is turned on.'; }); }; });
  }
  function start() { api('GET', '/api/me').then(function (m) { if (m.admin) return load(); }).catch(function () { /* signed out, or the server part is not there yet: show nothing */ }); }   // only the owner may ask for this list
  start();
  document.addEventListener('rest-changed', function (e) { if (data && !(e.detail && e.detail.from === 'admin')) start(); });
})();
