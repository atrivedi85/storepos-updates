/* /account: Restaurant Desk AI keys (Dec 22 2026). A key lets the assistant inside Restaurant Desk (the restaurant's PC) ask TrivediAI.
   Shown to logins with TrivediAI switched on, and to the site owner (who also sees everybody else's keys and can switch them off or delete them).
   A key is shown ONCE, right after it is made; the server keeps only a fingerprint of it. Server: cloud/src/ai-keys.js (/api/tai/keys...). */
(function () {
  'use strict';
  var box = document.getElementById('rdKeys'); if (!box) return;
  var data = null, note = '', ok = false, fresh = '';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function api(method, path, body) {
    return fetch(path, { method: method, credentials: 'same-origin', headers: body !== undefined ? { 'x-ld': '1', 'Content-Type': 'application/json' } : { 'x-ld': '1' }, body: body !== undefined ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || 'The server said ' + r.status); e.status = r.status; throw e; } return d; }); });
  }
  var day = function (t) { return t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'never'; };
  var TD = 'padding:8px', TH = 'padding:6px 8px';
  function rows(list, withUser) {
    return '<div style="overflow-x:auto;margin-top:14px"><table style="width:100%;border-collapse:collapse;font-size:15px"><thead><tr style="text-align:left">' +
      (withUser ? '<th style="' + TH + ' 6px 0">Login</th>' : '') + '<th style="' + TH + (withUser ? '' : ' 6px 0') + '">Name</th><th style="' + TH + '">Made</th><th style="' + TH + '">Last used</th><th style="' + TH + '">Questions</th><th style="' + TH + '">Is it on?</th><th></th></tr></thead><tbody>' +
      list.map(function (k) {
        return '<tr style="border-top:1px solid rgba(128,128,128,.25)">' + (withUser ? '<td style="' + TD + ' 8px 0">' + esc(k.user) + '</td>' : '') +
          '<td style="' + TD + (withUser ? '' : ' 8px 0') + ';font-weight:700">' + esc(k.name) + '</td><td style="' + TD + ';white-space:nowrap">' + esc(day(k.made)) + '</td><td style="' + TD + ';white-space:nowrap">' + esc(day(k.last)) + '</td>' +
          '<td style="' + TD + '">' + k.uses + (k.fails ? ' (' + k.fails + ' not answered)' : '') + '</td><td style="' + TD + ';font-weight:700">' + (k.on ? 'On' : 'Off') + '</td>' +
          '<td style="padding:8px 0;text-align:right;white-space:nowrap"><button class="btn line sm" data-sw="' + esc(k.id) + '" data-on="' + (k.on ? '0' : '1') + '">' + (k.on ? 'Switch off' : 'Switch on') + '</button> <button class="btn line sm" data-del="' + esc(k.id) + '" data-name="' + esc(k.name) + '">Delete</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  /* Restaurant POS has its own tab on My account (owner, Dec 22 2026), so nobody takes it for Store POS. The tab row shows only to people who
     have something on it; everybody else sees My account exactly as before. Open it directly with /account#restaurant. */
  var tabsBox = document.getElementById('acctTabs'), REST = ['ownerLinks', 'people', 'posCodes', 'app'], MINE = ['restAdmin', 'restPlaces', 'rdKeys'], wantR = function () { return location.hash === '#restaurant' || /[?&]tab=restaurant(&|$)/.test(location.search); }, tab = wantR() ? 'r' : 'a';
  var keysHas = false, restHas = false, waiting = 0;   // the tab shows for people with keys, and (Dec 23 2026) for people with Restaurant POS or a restaurant: restplaces.js and restadmin.js say so with "rest-tab"
  function tabs(k) {
    if (k !== undefined) keysHas = k; var has = keysHas || restHas;
    if (!tabsBox) return;
    var r = has && tab === 'r';
    REST.forEach(function (id) { var el = document.getElementById(id); if (el) el.hidden = r; });
    MINE.forEach(function (id) { var el = document.getElementById(id); if (el) el.hidden = has && !r; });
    if (!has) { tabsBox.innerHTML = ''; return; }
    var b = function (k, label) { var on = tab === k; return '<button type="button" role="tab" data-tab="' + k + '" aria-selected="' + on + '" style="font:inherit;font-weight:700;font-size:16px;min-height:48px;padding:10px 18px;cursor:pointer;background:none;border:0;border-bottom:3px solid ' + (on ? 'var(--accent)' : 'transparent') + ';color:' + (on ? 'var(--ink)' : 'var(--muted)') + '">' + label + '</button>'; };
    tabsBox.innerHTML = '<div role="tablist" aria-label="My account sections" style="display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid var(--line);margin-top:18px">' + b('a', 'My account') + b('r', 'Restaurant POS' + (waiting ? ' <span class="pill w" aria-label="' + waiting + ' waiting">' + waiting + '</span>' : '')) + '</div>';
    Array.prototype.forEach.call(tabsBox.querySelectorAll('[data-tab]'), function (el) { el.onclick = function () { tab = el.dataset.tab; try { history.replaceState(null, '', tab === 'r' ? '#restaurant' : location.pathname); } catch (e) { /* the tab still changes */ } tabs(); var now = tabsBox.querySelector('[aria-selected="true"]'); if (now) now.focus(); }; });
  }
  document.addEventListener('rest-tab', function (e) { var d = e.detail || {}; if ('has' in d) restHas = !!d.has; if ('waiting' in d) waiting = d.waiting; tabs(); });
  window.addEventListener('hashchange', function () { if (location.hash === '#restaurant') { tab = 'r'; tabs(); } });
  function view() {
    if (!data || (!data.can && !data.keys.length && !(data.others || []).length)) { box.innerHTML = ''; tabs(false); return; }
    tabs(true);
    box.innerHTML = '<div class="card" style="margin-top:22px" id="rdKeysCard"><h2>Restaurant Desk AI keys</h2>' +
      '<p style="font-weight:700">Restaurant Desk is the restaurant POS. It is a different product from Store POS: nothing on this tab changes a Store POS register, its licenses or its back office.</p>' +
      '<p>A key lets the assistant inside Restaurant Desk (on the restaurant\'s PC) ask TrivediAI. Make one key for each restaurant, then paste it in Restaurant Desk under Settings &gt; AI. ' +
      'The key is shown only once, so copy it right away. If a PC is lost or a key gets out, switch that key off or delete it here and the PC stops getting answers at once.</p>' +
      (data.can ? '<label class="lbl" for="rkName">Name for the key (the restaurant)</label><input class="f" id="rkName" maxlength="60" autocomplete="off" placeholder="Main Street Grill">' : '<p>TrivediAI is not turned on for your login, so you cannot make new keys.</p>') +
      (note ? '<p class="' + (ok ? 'ok' : 'err') + '" role="status">' + esc(note) + '</p>' : '') +
      (fresh ? '<p id="rkFresh" style="font:700 16px/1.4 ui-monospace,Consolas,monospace;word-break:break-all;margin:10px 0 4px;user-select:all">' + esc(fresh) + '</p>' : '') +
      '<div class="row" style="margin-top:12px">' + (data.can ? '<button class="btn pri sm" id="rkNew">Make a key</button>' : '') + (fresh ? '<button class="btn line sm" id="rkCopy">Copy key</button>' : '') + '</div>' +
      (data.keys.length ? rows(data.keys, false) : '') +
      ((data.others || []).length ? '<h3 style="margin:22px 0 0">Keys made by other people</h3><p style="font-size:14px;margin:4px 0 0">Only you, the owner, see this list. You can switch off or delete any key.</p>' + rows(data.others, true) : '') + '</div>';
    var nw = document.getElementById('rkNew');
    if (nw) nw.onclick = function () {
      var name = document.getElementById('rkName').value.trim(); if (!name) { note = 'Type a name for the key first, for example the restaurant\'s name.'; ok = false; fresh = ''; return view(); }
      nw.disabled = true;
      api('POST', '/api/tai/keys/new', { name: name }).then(function (d) { data = d; fresh = d.key; ok = true; note = 'Key made for ' + d.name + '. Copy it now and paste it in Restaurant Desk > Settings > AI. It will not be shown again.'; view(); })
        .catch(function (e) { note = e.message; ok = false; fresh = ''; view(); });
    };
    var cp = document.getElementById('rkCopy'); if (cp) cp.onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(fresh) : Promise.reject()).then(function () { cp.textContent = 'Copied'; }, function () { cp.textContent = 'Select the key and copy it'; }); };
    Array.prototype.forEach.call(box.querySelectorAll('[data-sw]'), function (b) { b.onclick = function () { api('POST', '/api/tai/keys/switch', { id: b.dataset.sw, on: b.dataset.on === '1' }).then(function (d) { data = d; note = ''; fresh = ''; view(); }).catch(function (e) { note = e.message; ok = false; view(); }); }; });
    Array.prototype.forEach.call(box.querySelectorAll('[data-del]'), function (b) { b.onclick = function () { if (!confirm('Delete the key "' + b.dataset.name + '"? The restaurant PC that uses it stops getting answers. This cannot be undone.')) return; api('POST', '/api/tai/keys/delete', { id: b.dataset.del }).then(function (d) { data = d; note = ''; fresh = ''; view(); }).catch(function (e) { note = e.message; ok = false; view(); }); }; });
  }
  api('GET', '/api/tai/keys').then(function (d) { data = d; view(); }).catch(function () { /* not signed in: show nothing */ });
})();
