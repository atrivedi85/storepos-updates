/* Small helpers shared by the Restaurant Desk pages: My account (restadmin.js, restplaces.js), /restaurant/link and /restaurant/download.
   Everything that comes from the server or a person goes through esc() before it is put in a page. Contract of the server part: cloud/src/rest.js. */
(function () {
  'use strict';
  var R = window.RestWeb = {};
  var esc = R.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  R.api = function (method, path, body) {
    return fetch(path, { method: method, credentials: 'same-origin', headers: body !== undefined ? { 'x-ld': '1', 'Content-Type': 'application/json' } : { 'x-ld': '1' }, body: body !== undefined ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || (r.status === 404 ? 'This part of the website is not ready yet. Try again later.' : 'The server said ' + r.status + '. Try again in a minute.')); e.status = r.status; e.code = d.code; throw e; } return d; }); },
        function () { throw new Error('No internet connection. Check it and try again.'); });
  };
  R.ago = function (t) {
    var ms = t ? Date.now() - new Date(t).getTime() : NaN; if (!t || isNaN(ms)) return 'never';
    var m = Math.round(ms / 60000), n = function (x, w) { return x + ' ' + w + (x === 1 ? '' : 's') + ' ago'; };
    if (m < 2) return 'just now'; if (m < 60) return n(m, 'minute'); if (m < 1440) return n(Math.round(m / 60), 'hour'); if (m < 43200) return n(Math.round(m / 1440), 'day');
    return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };
  // the little light: green when the PC was heard from in the last 45 minutes (it says hello every 15), amber when it was not, grey when there is no PC
  R.dot = function (p) { return '<span class="dot ' + (!p.linked ? '' : p.seen && Date.now() - new Date(p.seen).getTime() < 45 * 60000 ? 'g' : 'w') + '"></span>'; };
  R.pill = function (status) { return { active: '<span class="pill g">On</span>', pending: '<span class="pill w">Waiting for approval</span>', denied: '<span class="pill b">Not approved</span>', off: '<span class="pill b">Turned off</span>' }[status] || ''; };
  // the message line of a card; it takes the keyboard focus after an action, so it is read out and the person is not thrown to the top of the page
  R.note = function (n) { return n && n.text ? '<p class="' + (n.ok ? 'ok' : 'err') + '" role="status" tabindex="-1" data-note>' + esc(n.text) + '</p>' : ''; };
  R.focusNote = function (box) { var el = box.querySelector('[data-note]'); if (el) el.focus(); return !!el; };
  R.each = function (box, sel, fn) { Array.prototype.forEach.call(box.querySelectorAll(sel), fn); };
  R.signin = function () { return '/signin?next=' + encodeURIComponent(location.pathname + location.search); };
  R.signup = function () { return '/signup?app=restaurant&next=' + encodeURIComponent(location.pathname + location.search); };
  /* "Ask for access": a signed-in person without Restaurant POS. Only on the Restaurant pages, never on My account for everybody. */
  R.askCard = function (box, me, after) {
    var note = null, asked = !!me.asked;
    (function view() {
      box.innerHTML = '<div class="card rcard"><h2 tabindex="-1" data-h>' + (asked ? 'Your request was sent' : 'Restaurant POS is not turned on for you yet') + '</h2>' +
        (asked ? '<p>The owner of trivedipos.com has your request and turns Restaurant POS on for your account. Come back to this page after that.</p>'
          : '<p>You are signed in, but this account cannot use Restaurant POS yet. Ask for access and the owner of trivedipos.com gets your request.</p>') +
        (after ? '<p>' + after + '</p>' : '') + R.note(note) + '<div class="row">' + (asked ? '<button class="btn line" type="button" id="askAgain">Check again</button>' : '<button class="btn pri" type="button" id="askGo">Ask for access</button>') + '</div></div>';
      var b = document.getElementById('askGo'); if (b) b.onclick = function () { b.disabled = true; R.api('POST', '/api/rest/ask', {}).then(function () { asked = true; note = null; view(); box.querySelector('[data-h]').focus(); }, function (e) { note = { text: e.message }; view(); R.focusNote(box); }); };
      var a = document.getElementById('askAgain'); if (a) a.onclick = function () { location.reload(); };
    })();
  };
  var y = document.getElementById('y'); if (y) y.textContent = new Date().getFullYear();
})();
