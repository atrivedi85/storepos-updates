/* "Delete my account" for a signed-in person, on trivedipos.com/delete-account (server: cloud/src/account-delete.js).
   Signed out: a Sign in button; the e-mail request below stays for people who cannot sign in.
   The password never leaves the browser: only the same derived value that signing in sends. */
(function () {
  'use strict';
  var V = window.LDVault, box = document.getElementById('self'), info = null;
  if (!box) return;

  function api(method, path, body) {
    return fetch(path, { method: method, credentials: 'same-origin', headers: method === 'POST' ? { 'x-ld': '1', 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || 'That did not work. Try again.'); e.status = r.status; e.blockers = d.blockers; throw e; } return d; }); });
  }
  function el(tag, text, cls) { var e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
  function list(items) { var u = el('ul'); items.forEach(function (t) { u.appendChild(el('li', t)); }); return u; }
  function button(text, cls, fn) { var b = el('button', text, 'btn ' + cls); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function show(/* nodes */) { box.textContent = ''; box.appendChild(el('h2', 'Delete my account now')); for (var i = 0; i < arguments.length; i++) if (arguments[i]) box.appendChild(arguments[i]); box.hidden = false; }

  function signedOut() {
    var a = el('a', 'Sign in to delete it yourself', 'btn pri'); a.href = '/signin?next=/delete-account';
    var p = el('p'); p.appendChild(a);
    show(el('p', 'Sign in and you can delete your account yourself, right away. Cannot sign in? Use the e-mail request below.'), p);
  }
  function who() { return el('p', 'Signed in as ' + info.username + '.', 'who'); }

  function overview() {
    if (!info.allowed) {
      var warn = el('div', '', 'warn'); warn.appendChild(el('b', info.willDelete.length ? 'Before you can delete, hand this over first' : 'This account cannot be deleted here')); warn.appendChild(list(info.blockers));
      return show(who(), warn, button('Check again', 'sec', load));
    }
    show(who(), el('h3', 'This will be deleted'), list(info.willDelete), el('h3', 'This stays'), list(info.kept),
      el('p', 'This cannot be undone. Download anything you want to keep first.', 'strong'), button('Continue', 'danger', confirmStep));
  }

  function field(label, type, attrs) {
    var l = el('label', label), i = el('input', '', 'f'); i.type = type; for (var k in attrs) i.setAttribute(k, attrs[k]); l.appendChild(i); return { label: l, input: i };
  }
  function confirmStep() {
    var form = el('form'), pw = field('Your password', 'password', { autocomplete: 'current-password', name: 'password' });
    var code = info.tfa ? field(info.tfa === 'app' ? '6-digit code from your authenticator app' : '6-digit code we e-mail you', 'text', { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '8', name: 'code' }) : null;
    var word = field('Type ' + info.confirm + ' to confirm', 'text', { autocomplete: 'off', autocapitalize: 'characters', name: 'confirm' });
    var msg = el('p', '', 'err'); msg.setAttribute('role', 'alert');
    var go = button('Delete my account for good', 'danger'); go.type = 'submit';
    form.appendChild(pw.label);
    if (code) {
      form.appendChild(code.label);
      if (info.tfa === 'email') form.appendChild(button('E-mail me a code', 'sec sm', function () {
        var b = this; b.disabled = true; msg.textContent = '';
        api('POST', '/api/me/delete/code', {}).then(function () { b.textContent = 'Code sent. Check your e-mail'; }, function (e) { b.disabled = false; msg.textContent = e.message; });
      }));
    }
    form.appendChild(word.label); form.appendChild(msg);
    var row = el('div', '', 'row'); row.appendChild(go); row.appendChild(button('Cancel', 'sec', overview)); form.appendChild(row);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault(); msg.textContent = '';
      if (!pw.input.value) { msg.textContent = 'Type your password.'; return; }
      if (word.input.value.trim() !== info.confirm) { msg.textContent = 'Type ' + info.confirm + ' in capital letters to confirm.'; return; }
      go.disabled = true; go.textContent = 'Deleting…';
      V.authFor(info.username, pw.input.value).then(function (auth) { return api('POST', '/api/me/delete', { auth: auth, code: code ? code.input.value : '', confirm: word.input.value.trim() }); })
        .then(done, function (e) {
          if (e.blockers) { info.allowed = false; info.blockers = e.blockers; return overview(); }
          go.disabled = false; go.textContent = 'Delete my account for good'; msg.textContent = e.message;
        });
    });
    show(who(), form); pw.input.focus();
  }

  function done(d) {
    try { if (V.forgetKeys) V.forgetKeys(info.username); } catch (e) { /* nothing kept on this device */ }
    var lines = ['You are signed out on every device.'];
    if (d.pending && d.pending.computers) lines.push('Pictures, videos, documents and uploads on our AI computers are removed when that computer is next online.');
    if (d.pending && d.pending.pdf) lines.push('PdfStudio did not answer just now. Your PdfStudio files are removed automatically as soon as it does.');
    var a = el('a', 'Back to the home page', 'btn sec'); a.href = '/'; var p = el('p'); p.appendChild(a);
    show(el('p', 'Your account has been deleted.', 'strong'), list(lines), p);
    var slot = document.getElementById('acctSlot'); if (slot) slot.style.display = 'none';
    box.scrollIntoView();
  }

  function load() {
    api('GET', '/api/me/delete').then(function (d) { info = d; overview(); }, function (e) {
      if (e.status === 401) return signedOut();
      show(el('p', e.message, 'err'), button('Try again', 'sec', load));
    });
  }
  load();
})();
