/* /restaurant/download: the Windows program and the tablet app of Restaurant Desk, for people whose Trivedi account has Restaurant POS (Dec 23 2026).
   The server checks the access again at /restaurant/dl/windows and /restaurant/dl/tablet; /restaurant/dl/info says what is there (null = not yet). */
(function () {
  'use strict';
  var box = document.getElementById('dl'), steps = document.getElementById('steps'), R = window.RestWeb; if (!box || !R) return;
  var esc = R.esc, api = R.api;
  function facts(f) { var b = Number(f.bytes || f.size) || 0, a = []; if (f.version) a.push('Version ' + esc(f.version)); if (b) a.push(b < 1e6 ? Math.max(1, Math.round(b / 1e3)) + ' KB' : (b < 1e7 ? (b / 1e6).toFixed(1) : Math.round(b / 1e6)) + ' MB'); return a.join(' · '); }
  function one(title, text, f, href, label) {
    return '<div class="card rcard rdl"><h2>' + title + '</h2><p>' + text + '</p>' + (f ? '<a class="btn pri" href="' + href + '">' + label + '</a><p class="big">' + facts(f) + '</p>' : '<p class="big" style="margin-top:14px"><span class="pill w">Coming in a moment</span> This file is not ready yet. Look again later.</p>') + '</div>';
  }
  // the server sends people back here with ?err= when a download cannot start. Only its own sentences are shown, never any text someone puts in a link.
  var SAID = ['The account server did not answer. Try again in a minute.', 'Sign in with your Trivedi account first, then press Download again.', 'The download is being updated. Try again in a few minutes.', 'You started this download many times. Wait an hour and try again.'];
  function problem() { var e = new URLSearchParams(location.search).get('err'); return e === null ? '' : '<div class="rnarrow rcard" style="margin-bottom:16px">' + R.note({ text: SAID.indexOf(e) >= 0 ? e : 'The download did not start. Try again.' }) + '</div>'; }
  function ready(info) {
    var f = info && typeof info === 'object' ? info : {}, got = function (x) { return x && typeof x === 'object' && (x.version || x.bytes || x.size) ? x : null; };
    box.innerHTML = problem() + '<div class="two" style="grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:0 24px">' +
      one('For the counter PC', 'Windows 10 or 11, 64-bit.', got(f.windows), '/restaurant/dl/windows', 'Download for Windows') +
      one('For the tablets', 'Android 7 or newer. The same app is the server tablet and the kitchen screen.', got(f.tablet), '/restaurant/dl/tablet', 'Download the tablet app') + '</div>';
    steps.hidden = false;
  }
  function signedOut() {
    box.innerHTML = '<div class="card rcard rnarrow"><h2>You need a Trivedi account</h2><p>Create an account and the owner of trivedipos.com approves it and turns on Restaurant POS. Then you can download it here.</p><div class="row"><a class="btn pri" href="' + esc(R.signup()) + '">Create an account</a><a class="btn line" href="' + esc(R.signin()) + '">Sign in</a></div></div>';
  }
  api('GET', '/api/rest/me').then(function (me) {
    if (!me.on && !(me.places || []).some(function (p) { return p.status === 'active'; })) return R.askCard(box, me);
    return api('GET', '/restaurant/dl/info').then(ready, function (e) { if (e.status === 401) return signedOut(); if (e.status === 403) return R.askCard(box, me); ready(null); });
  }).catch(function (e) {
    if (e.status === 401) return signedOut();
    box.innerHTML = '<div class="card rcard rnarrow">' + R.note({ text: e.message }) + '<div class="row"><button class="btn line" type="button" id="retry">Try again</button></div></div>'; document.getElementById('retry').onclick = function () { location.reload(); };
  });
})();
