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

  // ---- copying (a web view may refuse the page's own clipboard call)
  try {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: function (t) { post({ t: 'copy', text: String(t) }); return Promise.resolve(); },
      readText: function () { return Promise.reject(new Error('not allowed')); }
    } });
  } catch (e) { /* the web view's own stays */ }

  // ---- PdfStudio: the same calls its own Android app gives (android-pdfstudio/README.md). Files shared to the app come in through
  // window.pdfAndroidOpen(name, data).
  if (tool === 'pdf') {
    var lock = window.__trivediLock || { status: 'unavailable', on: false };
    window.PdfAndroid = {
      saveFile: function (name, b64) { post({ t: 'pdfSave', name: String(name), data: String(b64) }); },
      shareFile: function (name, b64) { post({ t: 'pdfShare', name: String(name), data: String(b64) }); },
      printPdf: function (b64, name) { post({ t: 'pdfPrint', name: String(name), data: String(b64) }); },
      takeOpenedFile: function () { return ''; },
      getVersion: function () { return window.__trivediVersion || ''; },
      saveToken: function () { }, getToken: function () { return ''; }, clearToken: function () { },
      biometricStatus: function () { return lock.status; },
      setAppLock: function (on) { if (on && lock.status !== 'ok') return; lock.on = !!on; post({ t: 'lock', on: !!on }); },
      getAppLock: function () { return !!lock.on; }
    };
  }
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

    // ---- the mic: a web view has no speech recognition, so the phone's own does it (English, Gujarati, Hindi)
    if (window.__trivediSpeech) {
      var heardBy = null;
      var Rec = function () { this.lang = 'en-US'; };
      Rec.prototype.start = function () { heardBy = this; post({ t: 'mic', lang: this.lang }); };
      Rec.prototype.stop = function () { post({ t: 'micStop' }); };
      Rec.prototype.abort = function () { heardBy = null; post({ t: 'micAbort' }); };
      window.SpeechRecognition = window.webkitSpeechRecognition = Rec;
      window.__trivediSR = {
        words: function (text, last) { if (heardBy && heardBy.onresult) { var r = [{ transcript: text }]; r.isFinal = last; heardBy.onresult({ resultIndex: 0, results: [r] }); } },
        error: function (code) { if (heardBy && heardBy.onerror) heardBy.onerror({ error: code }); },
        end: function () { var h = heardBy; heardBy = null; if (h && h.onend) h.onend(); }
      };
    }

    // ---- "tell me when it is done": note which pictures, videos, ads and documents are still being made
    var real = window.fetch;
    window.fetch = function (input, init) {
      var p = real.apply(this, arguments);
      try {
        var url = String(input && input.url || input), m = /\/api\/tai\/(media|ad|doc)(\/[a-z]+)?(\?|$)/.exec(url);
        if (m) p.then(function (res) {
          if (res.ok) res.clone().json().then(function (d) {
            var j = d && d.job; if (!j || !j.id || !j.state) return;
            var mode = m[1] === 'media' ? '' : m[1];
            if (m[1] === 'media') { if (j.mode) mode = j.mode; else if (init && typeof init.body === 'string') try { mode = JSON.parse(init.body).mode || ''; } catch (e) { /* none */ } }
            post({ t: 'job', job: String(j.id), mode: String(mode), state: String(j.state) });
          }, function () { });
        }, function () { });
      } catch (e) { /* the page's own call goes on */ }
      return p;
    };

    // ---- files and words shared from another app: a new chat with them ready to send
    window.__trivediShare = function (text, files) {
      var n = document.getElementById('new'); if (n) n.click();
      var q = document.getElementById('q');
      if (files && files.length) {
        var dt = new DataTransfer();
        files.forEach(function (f) {
          var bin = atob(f.b64), u = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
          dt.items.add(new File([u], f.name, { type: f.mime }));
        });
        var input = document.getElementById('file');
        if (input) { input.files = dt.files; input.dispatchEvent(new Event('change')); }
      }
      if (text && q) { q.value = q.value ? q.value + '\n' + text : text; q.dispatchEvent(new Event('input')); }
    };

    // ---- what a finger needs that a mouse does not: the project and delete buttons are always visible; search the chats;
    // Copy, Share and Ask again under answers (as in the TrivediAI Android app)
    var extra = function () {
      var st = document.createElement('style');
      st.textContent = '.dk .pact,.dk .cdel{opacity:1!important}.tvfind{margin:0 4px 6px;padding:10px 12px;border-radius:10px;border:1px solid #3d3c39;background:#2b2a28;color:#f3f1ea;font:inherit;min-width:0}'
        + '.tvact{all:unset;cursor:pointer;margin-left:12px;text-decoration:underline;padding:6px 0}';
      document.head.appendChild(st);
      var filter = function () {
        var box = document.querySelector('.tvfind'), want = box ? box.value.trim().toLowerCase() : '';
        document.querySelectorAll('#chats .crow2').forEach(function (r) { var d = !want || r.textContent.toLowerCase().indexOf(want) >= 0 ? '' : 'none'; if (r.style.display !== d) r.style.display = d; });
      };
      var button = function (label, run) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'tvact'; b.textContent = label; b.onclick = function () { run(b); }; return b;
      };
      var words = function (msg) { var b = msg.querySelector('.bub'); return b ? b.innerText.trim() : ''; };
      var draw = function () {
        var chats = document.getElementById('chats');
        if (chats && !document.querySelector('.tvfind')) {
          var f = document.createElement('input'); f.className = 'tvfind'; f.type = 'search'; f.placeholder = 'Search chats'; f.setAttribute('aria-label', 'Search chats');
          f.oninput = filter; chats.parentNode.insertBefore(f, chats);
        }
        filter();
        var all = document.querySelectorAll('#col .msg.ai');
        all.forEach(function (msg, i) {
          var meta = msg.querySelector('.meta');
          if (!meta || msg.querySelector('.media') || !words(msg)) return;
          if (!meta.querySelector('.tvact')) {
            meta.appendChild(button('Copy', function (b) { post({ t: 'copy', text: words(msg) }); b.textContent = 'Copied'; }));
            meta.appendChild(button('Share', function () { post({ t: 'shareText', text: words(msg) }); }));
          }
          var again = meta.querySelector('.tvagain');
          if (i === all.length - 1 && !again) {
            var a = button('Ask again', function () {
              var mine = document.querySelectorAll('#col .msg.user .bub'), q = document.getElementById('q'), form = document.getElementById('form');
              if (!mine.length || !q || !form || q.value.trim()) return;
              q.value = mine[mine.length - 1].innerText.trim(); form.requestSubmit();
            });
            a.classList.add('tvagain'); meta.appendChild(a);
          } else if (i !== all.length - 1 && again) again.remove();
        });
      };
      var waiting = false;
      new MutationObserver(function () { if (waiting) return; waiting = true; setTimeout(function () { waiting = false; draw(); }, 200); }).observe(document.body, { childList: true, subtree: true });
    };
    if (document.body) extra(); else document.addEventListener('DOMContentLoaded', extra);
  }
})();
