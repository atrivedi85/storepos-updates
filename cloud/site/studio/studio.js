/* trivedipos.com/studio — the site owner's private page for jobs on his own Mac (face swap). Server: cloud/src/studio.js.
   The Mac program: home/agent/trivedi_home.py. Files go to the Mac in pieces and come back the same way; the website keeps none. */
(function () {
  'use strict';
  var app = document.getElementById('app');
  var PIECE = 2 * 1024 * 1024;
  var S = { status: null, jobs: [], note: '', ok: false, key: '', face: null, target: null, busy: false, up: '', pct: 0, open: {}, logs: {}, showKey: false };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function api(method, path, body) {
    return fetch(path, { method: method, credentials: 'same-origin', headers: body !== undefined ? { 'x-ld': '1', 'Content-Type': 'application/json' } : { 'x-ld': '1' }, body: body !== undefined ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || 'The server said ' + r.status); e.status = r.status; throw e; } return d; }); });
  }
  var size = function (n) { return n > 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; };
  var when = function (t) { return t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };
  var isVid = function (f) { return f && /^video\//.test(f.type || ''); };
  var WORDS = { 'new': 'Not started', waiting: 'Waiting', working: 'Working', done: 'Done', failed: 'Problem', cancelled: 'Cancelled' };

  function pcLine() {   // Dec 18 2026: the Windows PC that helps the Mac (only shown once one was set up)
    var p = S.status && S.status.pc, i = p && p.info;
    if (!p || !p.hasKey) return '';
    return '<p class="mac"><span class="dot ' + (p.online ? 'on' : 'off') + '"></span>Your PC is ' + (p.online ? 'connected (helps TrivediAI with pictures and a smaller chat model)' : 'not connected') + ' <small>' + (p.online ? esc(i && i.host ? i.host : '') : p.seen ? 'last seen ' + esc(when(p.seen)) : 'not seen yet') + '</small></p>';
  }
  function macLine() {
    var s = S.status, i = s && s.info;
    if (!s) return '';
    return macLine1() + pcLine();
  }
  function macLine1() {
    var s = S.status, i = s && s.info;
    if (s.online) return '<p class="mac"><span class="dot on"></span>Your Mac is connected <small>' + esc(i && i.host ? i.host + ' · ' : '') + (i && i.freeGB != null ? esc(i.freeGB) + ' GB free' : '') + '</small></p>' +
      (i && !i.engineReady ? '<p class="err" style="margin:-12px 0 18px">' + esc(i.engine || 'The face swap tool is not set up on the Mac yet.') + '</p>' : '');
    return '<p class="mac"><span class="dot off"></span>Your Mac is not connected <small>' + (s.seen ? 'last seen ' + esc(when(s.seen)) : s.hasKey ? 'not seen yet' : 'not set up yet') + '</small></p>';
  }
  function setupCard() {
    var s = S.status; if (!s) return '';
    if (S.key) return '<div class="card"><h2>Key for your Mac</h2><p>Copy this now. It is shown only this one time. Put it in the file <b>config.json</b> on the Mac (the setup guide says where).</p><div class="key" id="keyTxt">' + esc(S.key) + '</div><div class="row"><button class="btn pri sm" id="keyCopy">Copy key</button><button class="btn line sm" id="keyDone">I saved it</button></div></div>';
    if (!s.hasKey) return '<div class="card"><h2>Connect your Mac</h2><p>One time: make a key here and give it to the small program on your Mac. After that the Mac connects by itself whenever it is on.</p><div class="row" style="margin-top:12px"><button class="btn pri sm" id="keyNew">Make the key</button></div></div>';
    if (!s.online || S.showKey) return '<div class="card"><h2>' + (s.online ? 'Mac key' : 'Mac is off or asleep?') + '</h2><p>' + (s.online ? 'Making a new key stops the old one right away.' : 'Check that the Mac is on, awake and on the internet. The program starts by itself after a restart. If you lost the key or moved to a new Mac, make a new key (the old one stops working).') + '</p><div class="row" style="margin-top:12px"><button class="btn line sm" id="keyNew">Make a new key</button></div></div>';
    return '';
  }
  function drop(kind, title, hint, f) {
    return '<label class="drop' + (f ? ' has' : '') + '"><input type="file" hidden id="f_' + kind + '" accept="' + (kind === 'face' ? 'image/*' : 'image/*,video/*') + '">' +
      (f ? (isVid(f) ? '<video muted playsinline preload="metadata" src="' + esc(f.url) + '"></video>' : '<img alt="" src="' + esc(f.url) + '">') + '<span>' + esc(f.file.name) + ' · ' + size(f.file.size) + '</span>' : '<b>' + title + '</b><span>' + hint + '</span>') + '</label>';
  }
  function newCard() {
    var on = S.status && S.status.online;
    return '<div class="card"><h2>New face swap</h2><p>Use your own face or someone who said yes.</p>' +
      '<div class="pick" style="margin-top:14px">' + drop('face', '1. Face photo', 'A clear photo of the face to put in', S.face) + drop('target', '2. Photo or video to change', 'The video (or photo) that gets the new face', S.target) + '</div>' +
      '<label class="lbl" for="jName">Name (so you can find it later)</label><input class="f" id="jName" maxlength="80" placeholder="Birthday clip" value="' + esc(S.name || '') + '">' +
      '<label class="lbl" for="jQ">Quality</label><select class="f" id="jQ"><option value="fast"' + (S.q !== 'best' ? ' selected' : '') + '>Fast</option><option value="best"' + (S.q === 'best' ? ' selected' : '') + '>Best (slower)</option></select>' +
      (S.busy ? '<div class="bar"><i style="width:' + S.pct + '%"></i></div><p class="st">' + esc(S.up) + '</p>' : '') +
      (S.note ? '<p class="' + (S.ok ? 'ok' : 'err') + '" role="status">' + esc(S.note) + '</p>' : '') +
      '<div class="row" style="margin-top:14px"><button class="btn pri" id="go"' + (S.busy || !on ? ' disabled' : '') + '>' + (S.busy ? 'Sending…' : 'Start') + '</button>' + (!on ? '<span class="st">Your Mac has to be connected first.</span>' : '') + '</div></div>';
  }
  function jobRow(j) {
    var f = j.files || {}, r = f.result, open = S.open[j.id], src = '/api/studio/file?job=' + j.id + '&kind=result';
    var h = '<div class="job"><h3>' + esc(j.name || 'Face swap') + '<span class="tag ' + esc(j.state) + '">' + esc(WORDS[j.state] || j.state) + '</span></h3>' +
      '<p class="st">' + esc(when(j.made)) + (f.target ? ' · ' + esc(f.target.name || '') + ' (' + size(f.target.size || 0) + ')' : '') + (j.state === 'failed' && j.error ? '<br><span class="err">' + esc(j.error) + '</span>' : '') + '</p>';
    if (j.state === 'working' || j.state === 'waiting') h += '<div class="bar"><i style="width:' + (j.state === 'working' ? Math.max(3, j.progress || 0) : 0) + '%"></i></div><p class="st">' + (j.state === 'working' ? 'Working… ' + (j.progress || 0) + '%' : 'Waiting for its turn') + '</p>';
    if (j.state === 'done' && r && open) h += /^video\//.test(r.type || '') ? '<video controls playsinline preload="metadata" src="' + src + '"></video>' : '<img class="res" alt="Result" src="' + src + '">';
    h += '<div class="row" style="margin-top:10px">';
    if (j.state === 'done' && r) h += '<button class="btn pri sm" data-open="' + j.id + '">' + (open ? 'Hide' : 'Watch') + '</button><a class="btn line sm" href="' + src + '&dl=1">Download (' + size(r.size || 0) + ')</a>';
    if (j.state === 'working' || j.state === 'waiting') h += '<button class="btn line sm" data-cancel="' + j.id + '">Cancel</button>';
    if (j.state === 'failed' || j.state === 'cancelled') h += '<button class="btn line sm" data-again="' + j.id + '">Try again</button>';
    if (j.state === 'failed') h += '<button class="btn line sm" data-log="' + j.id + '">' + (S.logs[j.id] != null ? 'Hide details' : 'Details') + '</button>';
    if (j.state !== 'working' && j.state !== 'waiting') h += '<button class="btn danger sm" data-del="' + j.id + '">Delete</button>';
    h += '</div>' + (S.logs[j.id] != null ? '<pre class="log">' + esc(S.logs[j.id] || '(nothing written)') + '</pre>' : '') + '</div>';
    return h;
  }
  function view() {
    if (document.querySelector('.job video') && !document.querySelector('.job video').paused) return softUpdate();   // do not restart a video that is playing
    var keep = document.activeElement && document.activeElement.id, nm = document.getElementById('jName'), qq = document.getElementById('jQ');
    if (nm) S.name = nm.value; if (qq) S.q = qq.value;
    app.innerHTML = macLine() + pairCard() + setupCard() + newCard() +
      (S.status && S.status.online ? '<div class="card"><h2>My jobs</h2>' + (S.jobs.length ? S.jobs.map(jobRow).join('') : '<p>Nothing yet.</p>') + '</div>' : '') +
      (S.status && S.status.online && S.status.hasKey && !S.showKey && !S.key ? '<p class="st" style="font-size:14px"><a href="#" id="keyShow">Mac key</a></p>' : '');
    wire(); if (keep === 'jName') { var n = document.getElementById('jName'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
  }
  function softUpdate() { /* a video is playing: leave the page alone this round */ }
  function pick(kind, input) {
    var file = input.files && input.files[0]; if (!file) return;
    if (S[kind] && S[kind].url) URL.revokeObjectURL(S[kind].url);
    S[kind] = { file: file, url: URL.createObjectURL(file), type: file.type }; S.note = ''; view();
  }
  function sendFile(job, kind, file, base, share) {
    var off = 0;
    function next() {
      if (off >= file.size) return Promise.resolve();
      var part = file.slice(off, off + PIECE);
      return fetch('/api/studio/upload?job=' + job + '&kind=' + kind + '&name=' + encodeURIComponent(file.name) + '&offset=' + off + '&total=' + file.size, { method: 'POST', credentials: 'same-origin', headers: { 'x-ld': '1', 'Content-Type': 'application/octet-stream' }, body: part })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || 'The upload stopped (' + r.status + ').'); }); })
        .then(function () { off += part.size; S.pct = Math.round(base + share * off / file.size); S.up = 'Sending to your Mac… ' + S.pct + '%'; var b = document.querySelector('.card .bar i'), t = document.querySelector('.card .bar + .st'); if (b) b.style.width = S.pct + '%'; if (t) t.textContent = S.up; return next(); });
    }
    return next();
  }
  function go() {
    var nm = document.getElementById('jName').value.trim(), q = document.getElementById('jQ').value;
    if (!S.face) { S.note = 'Pick the face photo first.'; S.ok = false; return view(); }
    if (!S.target) { S.note = 'Pick the photo or video to change.'; S.ok = false; return view(); }
    S.name = nm; S.q = q; S.busy = true; S.note = ''; S.pct = 0; S.up = 'Sending to your Mac…'; view();
    var id, total = S.face.file.size + S.target.file.size, a = 100 * S.face.file.size / total;
    api('POST', '/api/studio/job', { name: nm || S.target.file.name.replace(/\.[^.]+$/, '') })
      .then(function (d) { id = d.job.id; return sendFile(id, 'face', S.face.file, 0, a); })
      .then(function () { return sendFile(id, 'target', S.target.file, a, 100 - a); })
      .then(function () { return api('POST', '/api/studio/start', { job: id, quality: q }); })
      .then(function () { S.busy = false; S.ok = true; S.note = 'Started. You can close this page; the Mac keeps working and you get an e-mail when it is ready.'; URL.revokeObjectURL(S.target.url); S.target = null; S.name = ''; view(); return load(); })
      .catch(function (e) { S.busy = false; S.ok = false; S.note = e.message + (id ? ' Nothing was started.' : ''); if (id) api('POST', '/api/studio/delete', { job: id }).catch(function () {}); view(); });
  }
  // A Mac's set-up file opened this page with #pair=<fingerprint of the key it made>. Ask the owner once, then tell the server.
  // Dec 18 2026: the Windows PC's set-up file adds &which=pc (the PC helps the Mac with pictures and a smaller chat model).
  var WHICH = /[#&]which=pc\b/i.test(location.hash || '') ? 'pc' : 'mac';
  var PAIR = (function () {
    var m = /[#&]pair=([a-f0-9]{64})\b/i.exec(location.hash || ''), v = m ? m[1].toLowerCase() : '';
    try { if (v) { localStorage.setItem('studio.pair', JSON.stringify({ v: v, t: Date.now(), w: WHICH })); history.replaceState(null, '', location.pathname); }
      else { var o = JSON.parse(localStorage.getItem('studio.pair') || 'null'); if (o && Date.now() - o.t < 15 * 60000) { v = o.v; WHICH = o.w === 'pc' ? 'pc' : 'mac'; } } } catch (e) { /* no storage: the hash alone still works */ }
    return v;
  })();
  function pairCard() {
    if (!PAIR) return '';
    var pcw = WHICH === 'pc', had = S.status && (pcw ? S.status.pc && S.status.pc.hasKey : S.status.hasKey), nm = pcw ? 'PC' : 'Mac';
    return '<div class="card" style="border:2px solid #e9a400"><h2>Connect this ' + nm + '?</h2><p>' + (pcw ? 'Your Windows PC just ran the set-up file and is asking to help the Mac with TrivediAI (pictures and a smaller chat model).' : 'A Mac just ran the set-up file and is asking to connect to your website for TrivediAI and Studio.') + ' Press Connect only if that was you, just now.</p><p class="st" style="font-size:13px">Its fingerprint: ' + esc(PAIR.slice(0, 8)) + '…' + esc(PAIR.slice(-6)) + (had ? ' · This replaces the ' + nm + ' that was connected before.' : '') + '</p><div class="row"><button class="btn pri" id="pairYes">Connect</button><button class="btn" id="pairNo">No, cancel</button></div></div>';
  }
  function pairDone() { PAIR = ''; try { localStorage.removeItem('studio.pair'); } catch (e) { /* */ } }
  function wire() {
    var on = function (id, fn) { var el = document.getElementById(id); if (el) el.onclick = fn; };
    on('pairYes', function () { api('POST', '/api/studio/pair', { hash: PAIR, which: WHICH }).then(function () { var nm = WHICH === 'pc' ? 'PC' : 'Mac'; pairDone(); S.ok = true; S.note = 'Connected. Your ' + nm + ' should show as connected within a minute.'; return load(); }).catch(function (e) { S.ok = false; S.note = e.message; view(); }); });
    on('pairNo', function () { pairDone(); view(); });
    ['face', 'target'].forEach(function (k) { var el = document.getElementById('f_' + k); if (el) el.onchange = function () { pick(k, el); }; });
    on('go', go);
    on('keyNew', function () { if (S.status.hasKey && !window.confirm('Make a new key? The Mac stops being connected until you put the new key in it.')) return; api('POST', '/api/studio/key', {}).then(function (d) { S.key = d.key; S.showKey = false; return load(); }).catch(function (e) { S.note = e.message; S.ok = false; view(); }); });
    on('keyCopy', function () { var b = this; (navigator.clipboard ? navigator.clipboard.writeText(S.key) : Promise.reject()).then(function () { b.textContent = 'Copied'; }, function () { b.textContent = 'Select the key and copy it'; }); });
    on('keyDone', function () { S.key = ''; view(); });
    on('keyShow', function (e) { e.preventDefault(); S.showKey = true; view(); });
    var each = function (attr, fn) { Array.prototype.forEach.call(app.querySelectorAll('[data-' + attr + ']'), function (b) { b.onclick = function () { fn(b.dataset[attr], b); }; }); };
    var act = function (path, body) { return api('POST', path, body).then(load).catch(function (e) { S.note = e.message; S.ok = false; view(); }); };
    each('open', function (id) { S.open[id] = !S.open[id]; var v = document.querySelector('.job video'); if (v) v.pause(); view(); });
    each('cancel', function (id) { act('/api/studio/cancel', { job: id }); });
    each('again', function (id) { act('/api/studio/start', { job: id, quality: 'fast' }); });
    each('del', function (id) { if (window.confirm('Delete this job and its files from the Mac?')) { delete S.open[id]; var v = document.querySelector('.job video'); if (v) v.pause(); act('/api/studio/delete', { job: id }); } });
    each('log', function (id) { if (S.logs[id] != null) { delete S.logs[id]; return view(); } api('GET', '/api/studio/log?job=' + id).then(function (d) { S.logs[id] = d.log || ''; view(); }).catch(function (e) { S.logs[id] = e.message; view(); }); });
  }
  function load() {
    return api('GET', '/api/studio/status').then(function (s) {
      S.status = s;
      if (!s.online) { S.jobs = []; return; }
      return api('GET', '/api/studio/jobs').then(function (d) { S.jobs = d.jobs || []; }, function () { /* keep the last list */ });
    }).then(function () { if (!S.busy) view(); }, function (e) {
      if (e.status === 401) { location.replace('/books/login?next=/studio/'); return; }
      app.innerHTML = '<div class="card"><h2>' + (e.status === 403 ? 'This page is private' : 'Could not load') + '</h2><p>' + esc(e.status === 403 ? 'It is only for the site owner.' : e.message) + '</p></div>'; stop = true;
    });
  }
  var stop = false;
  function tick() { if (stop) return; var live = S.jobs.some(function (j) { return j.state === 'working' || j.state === 'waiting'; }); setTimeout(function () { if (document.hidden || S.busy) return tick(); load().then(tick, tick); }, live ? 3000 : 12000); }
  load().then(tick);
})();
