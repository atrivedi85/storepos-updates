/* /account, site owner only: Store POS short codes. Paste a long license key (SPOS-…) and get a short code (TRV-XXXX-XXXX) to give the store.
   Server: cloud/src/poscode.js. Hidden for everyone else (the list call answers 403). */
(function () {
  'use strict';
  var box = document.getElementById('posCodes'); if (!box) return;
  var codes = [], note = '', ok = false, fresh = '';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function api(method, path, body) {
    return fetch(path, { method: method, credentials: 'same-origin', headers: body !== undefined ? { 'x-ld': '1', 'Content-Type': 'application/json' } : { 'x-ld': '1' }, body: body !== undefined ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || 'The server said ' + r.status); e.status = r.status; throw e; } return d; }); });
  }
  var day = function (t) { return t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; };
  function view() {
    box.innerHTML = '<div class="card" style="margin-top:22px"><h2>Store POS short codes</h2>' +
      '<p>Make the long license key in the License Maker as usual, paste it here, and give the store the short code instead. The short code works on the Download page and in Store POS (License key box). The store PC needs the internet the one time it is activated.</p>' +
      '<label class="lbl" for="pcKey">Long license key (starts with SPOS-)</label><textarea class="f code" id="pcKey" placeholder="SPOS-XXXXX-XXXXX-…" autocomplete="off" spellcheck="false"></textarea>' +
      (note ? '<p class="' + (ok ? 'ok' : 'err') + '" role="status">' + esc(note) + '</p>' : '') +
      (fresh ? '<p style="font-size:28px;font-weight:800;letter-spacing:.04em;margin:10px 0 4px" id="pcFresh">' + esc(fresh) + '</p>' : '') +
      '<div class="row" style="margin-top:12px"><button class="btn pri sm" id="pcMake">Make short code</button>' + (fresh ? '<button class="btn line sm" id="pcCopy">Copy code</button>' : '') + '</div>' +
      (codes.length ? '<div style="overflow-x:auto;margin-top:18px"><table style="width:100%;border-collapse:collapse;font-size:15px"><thead><tr style="text-align:left"><th style="padding:6px 8px 6px 0">Code</th><th style="padding:6px 8px">Store</th><th style="padding:6px 8px">Key ends</th><th style="padding:6px 8px">Made</th><th style="padding:6px 8px">Used</th><th></th></tr></thead><tbody>' +
        codes.map(function (c) { return '<tr style="border-top:1px solid rgba(128,128,128,.25)"><td style="padding:8px 8px 8px 0;font-weight:700;white-space:nowrap">' + esc(c.code) + '</td><td style="padding:8px">' + esc(c.store) + '</td><td style="padding:8px;white-space:nowrap">' + (c.exp ? esc(c.exp) : 'never') + '</td><td style="padding:8px;white-space:nowrap">' + esc(day(c.made)) + '</td><td style="padding:8px">' + c.uses + (c.uses === 1 ? ' time' : ' times') + '</td><td style="padding:8px 0;text-align:right"><button class="btn line sm" data-del="' + esc(c.code) + '">Remove</button></td></tr>'; }).join('') +
        '</tbody></table></div><p style="font-size:14px">Removing a code only stops the short code. A store that already activated keeps working, and the long key itself stays valid.</p>' : '') + '</div>';
    document.getElementById('pcMake').onclick = function () {
      var k = document.getElementById('pcKey').value.trim(); if (!k) { note = 'Paste the long license key first.'; ok = false; fresh = ''; return view(); }
      api('POST', '/api/poscode/make', { key: k }).then(function (d) { codes = d.codes; fresh = d.code; ok = true; note = (d.existed ? 'This key already had a short code' : 'Short code made') + ' for ' + (d.store || 'this store') + (d.locked ? '. Note: this key is locked to one computer, so it only activates that PC.' : '.'); view(); })
        .catch(function (e) { note = e.message; ok = false; fresh = ''; view(); });
    };
    var cp = document.getElementById('pcCopy'); if (cp) cp.onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(fresh) : Promise.reject()).then(function () { cp.textContent = 'Copied'; }, function () { cp.textContent = 'Select the code and copy it'; }); };
    Array.prototype.forEach.call(box.querySelectorAll('[data-del]'), function (b) { b.onclick = function () { if (!confirm('Remove the short code ' + b.dataset.del + '?')) return; api('POST', '/api/poscode/delete', { code: b.dataset.del }).then(function (d) { codes = d.codes; note = ''; fresh = ''; view(); }).catch(function (e) { note = e.message; ok = false; view(); }); }; });
  }
  api('GET', '/api/poscode/list').then(function (d) { codes = d.codes || []; view(); }).catch(function () { /* not the site owner, or not signed in: show nothing */ });
})();
