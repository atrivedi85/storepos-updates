/* /restaurant/link: connect a restaurant PC to a Trivedi account (Dec 23 2026). Restaurant Desk on the PC opens this page with ?c=XXXX-XXXX in the
   person's own browser. The person signs in here, checks the code and the PC name, picks or names the restaurant and presses Connect.
   Nothing is ever connected without that press. Server: cloud/src/rest.js (/api/rest/link). */
(function () {
  'use strict';
  var box = document.getElementById('link'), R = window.RestWeb; if (!box || !R) return;
  var esc = R.esc, api = R.api, me = null, who = null, info = null, code = '', pick = '', newName = '', timer = 0;
  // "abcd efgh", "ABCDEFGH" and "ABCD-EFGH" are the same code
  function clean(s) { var t = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return t.length === 8 ? t.slice(0, 4) + '-' + t.slice(4) : ''; }
  function show(html, quiet) { box.innerHTML = '<div class="card rcard">' + html + '</div>'; var h = box.querySelector('h2'); if (h && !quiet) { h.tabIndex = -1; h.focus(); } }
  var err = function (m) { return R.note(m ? { text: m } : null); };
  var btn = function (id, label, kind) { return '<button class="btn ' + (kind || 'pri') + '" type="button" id="' + id + '">' + label + '</button>'; };
  var on = function (id, f) { var b = document.getElementById(id); if (b) b.onclick = f; };
  var here = function () { history.replaceState(null, '', '/restaurant/link' + (code ? '?c=' + code : '')); };

  function signedOut() {
    show('<h2>Sign in first</h2><p>' + (code ? 'Your code is <b style="color:var(--ink)">' + esc(code) + '</b>. ' : '') + 'Sign in with your Trivedi account to go on. You come straight back to this page.</p>' +
      '<div class="row"><a class="btn pri" href="' + esc(R.signin()) + '">Sign in</a><a class="btn line" href="' + esc(R.signup()) + '">Create an account</a></div>' +
      '<p style="font-size:14.5px;margin-top:14px">A new account has to be approved by the owner first. You can keep setting up Restaurant Desk meanwhile, and connect it later.</p>', true);
  }
  function enter(msg, again) {
    clearTimeout(timer);
    show('<h2>' + (again || 'Type the code from your PC') + '</h2><p>' + (again ? 'Press Connect in Restaurant Desk again to get a new code, then type it here.' : 'Restaurant Desk shows a code when you press Connect. It looks like ABCD-1234.') + '</p>' + err(msg) +
      '<form id="cf"><label class="lbl" for="cc">Code</label><input class="f rcode" id="cc" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" placeholder="XXXX-XXXX" style="max-width:280px"><div class="row"><button class="btn pri" type="submit">Go on</button></div></form>', !again && !msg);
    if (msg) R.focusNote(box); else if (!again) document.getElementById('cc').focus();
    document.getElementById('cf').onsubmit = function (e) { e.preventDefault(); var c = clean(document.getElementById('cc').value); if (!c) return enter('The code has 8 letters and numbers. Look at the PC and type it again.'); code = c; here(); check(); };
  }
  var expired = function (msg) { info = null; code = ''; here(); enter(msg, 'This code does not work any more'); };
  function failed(e) {   // the code is wrong, used or too old: ask for a new one; anything else: try again
    if (e.status === 401) return signedOut();
    if (e.status === 404 || e.status === 410 || e.status === 400) return expired(e.message);
    show('<h2>That did not work</h2>' + err(e.message) + '<div class="row">' + btn('retry', 'Try again') + '</div>'); on('retry', function () { location.reload(); });
  }
  var mine = function () { return (info.places || []).filter(function (p) { return !p.role || p.role === 'owner'; }); };
  var usable = function () { return mine().filter(function (p) { return p.status === 'active'; }); };

  function check() {
    show('<p>Checking the code…</p>', true);
    return api('GET', '/api/rest/link?c=' + encodeURIComponent(code)).then(function (d) {
      info = d; info.places = d.places || me.places || [];
      clearTimeout(timer); var left = Number(new Date(d.exp)) - Date.now(); if (left > 0) timer = setTimeout(function () { if (info) expired('The code ran out. Codes work for 15 minutes.'); }, Math.min(left, 2e9));
      form();
    }, failed);
  }
  function pcBox() {
    return '<div class="rbox"><p>PC</p><p style="color:var(--ink);font-weight:700;overflow-wrap:anywhere">' + esc(info.devName || 'Restaurant PC') + '</p><p style="margin-top:10px">Code</p><p class="rcode">' + esc(code) + '</p></div>' +
      '<p class="rwarn">Only continue if you started this on your own PC and the PC shows the same code.</p>' +
      (who ? '<p>Signed in as <b style="color:var(--ink)">' + esc(who.name || who.username) + '</b>' + (who.email && who.email !== who.name ? ' (' + esc(who.email) + ')' : '') + '. <a href="' + esc(R.signin()) + '" style="display:inline-block;padding:10px 0">Use another account</a></p>' : '');
  }
  function form(msg) {
    var list = usable(), waiting = mine().filter(function (p) { return p.status === 'pending'; });
    if (!list.length && me.canAdd !== 'yes') {
      show('<h2>' + (waiting.length ? 'Your restaurant is waiting for approval' : 'There is no restaurant to connect') + '</h2><p>' + (waiting.length ? esc(waiting[0].name) + ' has to be approved by the owner of trivedipos.com first. You get an e-mail when it is decided. Then press Connect in Restaurant Desk again.' : 'None of your restaurants is turned on right now. Look at My restaurants, or write to the owner.') + '</p><div class="row"><a class="btn pri" href="/account?tab=restaurant">My restaurants</a></div>');
      return;
    }
    var h = '<h2>Is this your PC?</h2>' + pcBox() + '<form id="lf">';
    if (!list.length) h += '<label class="lbl" for="nm">What is your restaurant called?</label><input class="f" id="nm" maxlength="60" autocomplete="organization" placeholder="Main Street Grill" value="' + esc(newName) + '">';
    else {
      if (list.length === 1) pick = list[0].id;
      h += '<fieldset class="rpick"><legend>' + (list.length === 1 ? 'Connect it to your restaurant' : 'Which restaurant is this PC in?') + '</legend>' + list.map(function (p) { return '<label><input type="radio" name="pl" value="' + esc(p.id) + '"' + (pick === p.id ? ' checked' : '') + '><span><b>' + esc(p.name) + '</b><small>' + (p.linked ? 'Has a PC now' + (p.devName ? ': ' + esc(p.devName) : '') : 'No PC connected yet') + '</small></span></label>'; }).join('') + '</fieldset>' +
        '<p style="font-size:14.5px">Is this PC in a different restaurant? Add it under <a href="/account?tab=restaurant">My restaurants</a> first.</p>';
    }
    show(h + err(msg) + '<div class="row"><button class="btn pri" type="submit" id="go">Connect</button><a class="btn line" href="/account?tab=restaurant">Cancel</a></div></form>', !!msg);
    if (msg) R.focusNote(box);
    document.getElementById('lf').onsubmit = function (e) {
      e.preventDefault(); var nm = document.getElementById('nm');
      if (nm) { newName = nm.value.trim(); if (!newName) return form('Type the name of your restaurant.'); return makePlace(); }
      var r = box.querySelector('input[name=pl]:checked'); if (!r) return form('Choose the restaurant first.');
      pick = r.value; var p = list.filter(function (x) { return x.id === pick; })[0]; if (p.linked) return replace(p); connect(p, false);
    };
  }
  function makePlace() {   // the first restaurant is named right here
    document.getElementById('go').disabled = true;
    api('POST', '/api/rest/place', { name: newName }).then(function (d) {
      var p = { id: d.id, name: newName, role: 'owner', status: d.status, linked: false }; info.places = info.places.concat(p); pick = d.id; me.canAdd = 'ask';
      if (p.status === 'active') connect(p, false); else form();
    }, function (e) { if (e.status === 401) return signedOut(); form(e.message); });
  }
  function replace(p, msg) {
    show('<h2>Replace the PC of ' + esc(p.name) + '?</h2><div class="rwarn"><p><b>' + esc(p.name) + ' already has a PC</b>' + (p.devName ? ': ' + esc(p.devName) : '') + (p.seen ? ', last seen ' + esc(R.ago(p.seen)) : '') + '.</p><p>A restaurant has one counter PC. If you go on, <b>' + esc(info.devName || 'the new PC') + '</b> takes its place and the old PC is disconnected. The old PC stops taking new orders after 3 days.</p><p>Orders, menu and sales on the old PC stay on it. They do not move to the new PC by themselves.</p></div>' + err(msg) +
      '<div class="row">' + btn('repGo', 'Replace the PC', 'danger') + btn('repNo', 'Go back', 'line') + '</div>', !!msg);
    if (msg) R.focusNote(box);
    on('repNo', function () { form(); }); on('repGo', function () { connect(p, true); });
  }
  function connect(p, rep) {
    R.each(box, 'button', function (b) { b.disabled = true; });
    var body = { c: code, place: p.id }; if (rep) body.replace = true;
    api('POST', '/api/rest/link', body).then(function (d) {
      var pcName = info.devName || 'your PC'; clearTimeout(timer); info = null; code = ''; here();
      show('<h2><span class="dot g"></span>Connected</h2><p style="color:var(--ink);font-size:17px"><b>' + esc((d.place || p).name) + '</b> is connected to ' + esc(pcName) + '. You can go back to Restaurant Desk.</p><p>Restaurant Desk notices it by itself in a few seconds. You can close this page.</p><div class="row"><a class="btn line" href="/account?tab=restaurant">My restaurants</a><a class="btn line" href="/restaurant/download">Get the tablet app</a></div>');
    }, function (e) {
      if (e.code === 'replace' && !rep) { p.linked = true; return replace(p); }   // another PC was connected meanwhile
      if (e.status === 409 || e.status === 403 || e.status === 429) return rep ? replace(p, e.message) : form(e.message);
      if (!e.status || e.status >= 500) return rep ? replace(p, e.message) : form(e.message);
      failed(e);
    });
  }
  function start() {
    var typed = new URLSearchParams(location.search).get('c'); code = clean(typed);
    api('GET', '/api/rest/me').then(function (d) {
      me = d; me.places = d.places || [];
      return api('GET', '/api/me').then(function (m) { who = m; }, function () { /* the page works without the name */ }).then(function () {
        if (!me.on) return R.askCard(box, me, 'After that, press Connect in Restaurant Desk again. A code works for 15 minutes, so you need a new one then.');
        if (!code) return enter(typed ? 'That code is not complete. Look at the PC and type it again.' : '');
        return check();
      });
    }).catch(function (e) { if (e.status === 401) return signedOut(); show('<h2>That did not work</h2>' + err(e.message) + '<div class="row">' + btn('retry', 'Try again') + '</div>'); on('retry', function () { location.reload(); }); });
  }
  start();
})();
