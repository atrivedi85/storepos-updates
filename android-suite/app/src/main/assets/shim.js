/* Put into our own pages (trivedipos.com, top frame only) before they run, by the Trivedi Android app. It gives the pages the things a phone's
   web view does not do by itself: saving files made in the page, printing, reading aloud, and PdfStudio's save / share / print calls.
   window.__trivediTool is set just before this file: "ledger", "pdf", "ai" or "page". */
(function () {
  'use strict';
  try { if (window.top !== window || window.__trivediShim || !window.TrivediNative) return; } catch (e) { return; }
  window.__trivediShim = true;
  var tool = window.__trivediTool || 'page';
  var post = function (o) { try { window.TrivediNative.postMessage(JSON.stringify(o)); } catch (e) { /* app closing */ } };

  // the website's own account button would offer Hotel Desk, Store POS and its own Sign out; the app has its own bars
  function style() {
    var s = document.createElement('style');
    s.textContent = '[data-account-bar]{display:none!important}';
    (document.head || document.documentElement).appendChild(s);
  }
  if (document.head) style(); else document.addEventListener('DOMContentLoaded', style);

  // ---- downloads of files made inside the page
  var made = new Map(), create = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function (o) {
    var u = create(o);
    if (o instanceof Blob) { made.set(u, o); if (made.size > 60) made.delete(made.keys().next().value); }
    return u;
  };
  function sendBlob(blob, name) {
    if (blob.size > 100 * 1024 * 1024) { post({ t: 'tooBig' }); return; }
    var f = new FileReader();
    f.onloadend = function () { var s = String(f.result || ''); post({ t: 'save', name: name, mime: blob.type || '', data: s.slice(s.indexOf(',') + 1) }); };
    f.readAsDataURL(blob);
  }
  function save(a) {
    var href = a.href || '', name = a.getAttribute('download') || '';
    if (href.indexOf('blob:') === 0 && made.has(href)) sendBlob(made.get(href), name);
    else if (href.indexOf('blob:') === 0 || href.indexOf('data:') === 0) fetch(href).then(function (r) { return r.blob(); }).then(function (b) { sendBlob(b, name); }, function () { post({ t: 'saveFailed' }); });
    else if (href.indexOf('https://') === 0) post({ t: 'url', url: href, name: name });
    else return false;
    return true;
  }
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download') && save(this)) return; return click.apply(this, arguments); };
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (a && save(a)) e.preventDefault();
  }, true);

  // ---- printing (a web view ignores window.print)
  window.print = function () { post({ t: 'print' }); };

  // ---- pull to refresh only when nothing under the finger is scrolled down, typed in or drawn on
  if (tool === 'ledger') document.addEventListener('touchstart', function (e) {
    var n = e.target, ok = true;
    while (n && n.nodeType === 1) {
      if (n.scrollTop > 0 || /^(INPUT|TEXTAREA|SELECT|CANVAS)$/.test(n.tagName) || n.getAttribute('role') === 'dialog' || /(^|\s|-)(modal|overlay|dialog)(\s|-|$)/i.test(String(n.className))) { ok = false; break; }
      n = n.parentElement;
    }
    post({ t: 'pull', ok: ok });
  }, { capture: true, passive: true });

  // ---- PdfStudio: the same calls its own Android app gives (android-pdfstudio/README.md). App lock and "open with" are not in this app.
  if (tool === 'pdf') window.PdfAndroid = {
    saveFile: function (name, b64) { post({ t: 'pdfSave', name: String(name), data: String(b64) }); },
    shareFile: function (name, b64) { post({ t: 'pdfShare', name: String(name), data: String(b64) }); },
    printPdf: function (b64, name) { post({ t: 'pdfPrint', name: String(name), data: String(b64) }); },
    takeOpenedFile: function () { return ''; },
    getVersion: function () { return window.__trivediVersion || ''; },
    saveToken: function () { }, getToken: function () { return ''; }, clearToken: function () { },
    biometricStatus: function () { return 'unavailable'; }, setAppLock: function () { }, getAppLock: function () { return false; }
  };

  if (tool === 'ai') {
    // ---- "Listen": a web view has no speech of its own, so the phone reads it
    if (!window.speechSynthesis) {
      var now = null;
      window.SpeechSynthesisUtterance = function (t) { this.text = t; this.lang = 'en-US'; };
      Object.defineProperty(window, 'speechSynthesis', { value: {
        speak: function (u) { now = u; post({ t: 'speak', text: String(u.text || '').slice(0, 20000), lang: String(u.lang || '') }); },
        cancel: function () { now = null; post({ t: 'hush' }); },
        getVoices: function () { return []; }
      } });
      window.__trivediSpoken = function () { var u = now; now = null; if (u && u.onend) u.onend(); };
    }
    // ---- "Print / Save as PDF" on a document card: the page prints from inside a small frame, which a web view cannot do
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-fact="print"]') : null;
      var card = b && b.closest('.fcard'), f = card && card.querySelector('iframe');
      if (!f) return;
      e.preventDefault(); e.stopPropagation();
      post({ t: 'printHtml', html: f.srcdoc || '' });
    }, true);
  }
})();
