/* Put into our own pages (trivedipos.com, top frame only) before they run, by the Trivedi iPhone / iPad app. It gives the pages the things a
   web view does not do by itself (printing, PdfStudio's save / share / print calls, files shared into TrivediAI) and a few things a finger
   needs. Kept in step with the Android app's android-suite/app/src/main/assets/shim.js. Downloads need nothing here: iOS handles them.
   window.__trivediTool is set just before this file: "ledger", "pdf", "ai" or "page". */
(function () {
  'use strict';
  try {
    if (window.top !== window || window.__trivediShim || !window.webkit.messageHandlers.trivedi) return;
    // __trivediHost exists only in a Debug build under test (the test copy of the website)
    if (location.protocol !== 'https:' || !(/^(www\.)?trivedipos\.com$/.test(location.hostname) || (window.__trivediHost && location.hostname === window.__trivediHost))) return;
  } catch (e) { return; }
  window.__trivediShim = true;
  var tool = window.__trivediTool || 'page';
  var post = function (o) { try { window.webkit.messageHandlers.trivedi.postMessage(o); } catch (e) { /* app closing */ } };

  // ---- the pages inside the app: no second header and no second bottom bar. The same list as the Android app's shim.js (SKIN);
  // if the website changes a name, that rule simply does nothing.
  var SKIN = {
    // the website's own account button would offer Hotel Desk, Store POS and its own Sign out; the app has its own menu.
    // Inside the app there is also nothing to download and no "try it free" offer (app store rules): those go too.
    always: '[data-account-bar]{display:none!important}'
      + 'a[href="/ai/android"],a[href="https://trivedipos.com/ai/android"],a[href="/download"],a[href^="/download#"],a[href="https://trivedipos.com/download"],a[href*="atrivedi85/storepos-updates/releases/"]{display:none!important}'
      + '#lockTrial,.mh-trial{display:none!important}',
    // account and privacy pages: the app shows its own back bar, so the website's header (with its links to other products) goes
    site: 'header.top,body>footer,footer.foot{display:none!important}',
    sitePaths: /^\/(account|delete-account|trivedi-privacy|pdfstudio-privacy|ai-privacy|ai\/privacy)\/?$/,
    signinPaths: /^\/(signin|signup|books\/login|books\/invite)\/?$/,
    // Ledger Desk, PdfStudio and the sign-in card lay themselves out for the app: nothing of theirs is moved or restyled
    ai: '.dk .top{padding-right:10px!important}'
  };
  // (a demo page of a test build stands in for the app's own page)
  var path = location.pathname.replace(/demo$/, '');
  var signIn = SKIN.signinPaths.test(path);
  function skinFor() {
    if (signIn) return SKIN.always;
    if (SKIN.sitePaths.test(path)) return SKIN.always + SKIN.site;
    return SKIN.always + (tool === 'ai' ? SKIN.ai : '');
  }
  // a page that says it knows the app (class "inapp" on <html>, window.trivediAI.inApp) lays itself out: only the store rules stay
  var sheet = null;
  function layout() {
    var h = document.documentElement, own = !SKIN.sitePaths.test(path) && !!((h.classList && h.classList.contains('inapp')) || (window.trivediAI && window.trivediAI.inApp));
    var css = own ? SKIN.always : skinFor();
    if (sheet && sheet.textContent !== css) sheet.textContent = css;
  }
  function style() {
    sheet = document.createElement('style');
    sheet.textContent = skinFor();
    (document.head || document.documentElement).appendChild(sheet);
    layout();
    new MutationObserver(layout).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('load', layout);
    window.addEventListener('trivediai-ready', layout);
  }
  if (document.head) style(); else document.addEventListener('DOMContentLoaded', style);

  // App Store rule: no mention of other phone platforms. CSS hides the links; these words have to be taken out of My account.
  if (/^\/account\/?$/.test(path)) {
    var plain = function () {
      document.querySelectorAll('.apsub').forEach(function (n) { var t = n.textContent.replace(/\s*Also an Android app\.?/i, ''); if (t !== n.textContent) n.textContent = t; });
    };
    document.addEventListener('DOMContentLoaded', function () { plain(); new MutationObserver(plain).observe(document.body, { childList: true, subtree: true }); });
  }

  // ---- the back swipe: the page closes what is open on top first; false = nothing to close. Same rule as the Android app.
  window.__trivediBack = function () {
    if (window.trivediAI && window.trivediAI.back) return !!window.trivediAI.back();
    if (window.pdfAndroidBack) return !!window.pdfAndroidBack();
    if (tool === 'ledger' && window.ledgerDesk && window.ledgerDesk.ready && window.ledgerDesk.back) return !!window.ledgerDesk.back();
    return false;
  };

  // ---- the colour at the top of the page, so the app can carry it up behind the clock
  var lastTop = null;
  function top() {
    var n = document.elementFromPoint(Math.floor(window.innerWidth / 2), 1), c = '';
    while (n) { c = getComputedStyle(n).backgroundColor; if (c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)') break; n = n.parentElement; c = ''; }
    if (!c && document.body) c = getComputedStyle(document.body).backgroundColor;
    if (c !== lastTop) { lastTop = c; post({ t: 'top', color: c }); }
  }
  document.addEventListener('DOMContentLoaded', top);
  window.addEventListener('load', top);
  setInterval(top, 1200);

  // ---- saving files: many pages free the blob a second or so after the tap, and iOS may not have read it yet. It is freed
  // two minutes later instead, so every save (and every "Open page") gets its bytes.
  var revoke = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = function (u) { setTimeout(function () { revoke(u); }, 120000); };

  // ---- printing (a web view ignores window.print)
  window.print = function () { post({ t: 'print' }); };

  // ---- "Share" from a page, where the web view has no navigator.share of its own
  if (!navigator.share) {
    navigator.share = function (d) {
      var t = [d && d.title, d && d.text, d && d.url].filter(Boolean).join('\n');
      if (!t) return Promise.reject(new TypeError('Nothing to share'));
      post({ t: 'shareText', text: t });
      return Promise.resolve();
    };
  }

  // ---- pull to refresh only when nothing under the finger is scrolled down, typed in or drawn on
  if (tool === 'ledger') document.addEventListener('touchstart', function (e) {
    var n = e.target, ok = true;
    while (n && n.nodeType === 1) {
      if (n.scrollTop > 0 || /^(INPUT|TEXTAREA|SELECT|CANVAS)$/.test(n.tagName) || n.getAttribute('role') === 'dialog' || /(^|\s|-)(modal|overlay|dialog)(\s|-|$)/i.test(String(n.className))) { ok = false; break; }
      n = n.parentElement;
    }
    post({ t: 'pull', ok: ok });
  }, { capture: true, passive: true });

  // ---- PdfStudio: the calls its own iPhone app gives (ios-pdfstudio/README.md). Files opened in the app come in through
  // window.pdfAndroidOpen(name, data). Sign-in is the shared one, so no token is kept here.
  if (tool === 'pdf') {
    var lock = function () { return window.__trivediLock || { status: 'unavailable', on: false }; };
    window.PdfIOS = {
      saveFile: function (name, b64) { post({ t: 'pdfSave', name: String(name), data: String(b64) }); },
      shareFile: function (name, b64) { post({ t: 'pdfShare', name: String(name), data: String(b64) }); },
      printPdf: function (b64, name) { post({ t: 'pdfPrint', name: String(name), data: String(b64) }); },
      takeOpenedFile: function () { return ''; },
      getVersion: function () { return window.__trivediVersion || ''; },
      saveToken: function () { }, getToken: function () { return ''; }, clearToken: function () { },
      biometricStatus: function () { return lock().status; },
      setAppLock: function (on) { if (on && lock().status !== 'ok') return; lock().on = !!on; post({ t: 'lock', on: !!on }); },
      getAppLock: function () { return !!lock().on; }
    };
  }
  if (tool === 'ai') {
    // ---- voice typing: the web view may offer the iPhone's speech typing and then refuse it ("service-not-allowed").
    // Then it is taken away and the page starts again, so its own way (record for the AI computer) is used.
    (function () {
      var Real = window.SpeechRecognition || window.webkitSpeechRecognition;
      var store = function (k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* none */ } return null; };
      var none = function () { ['SpeechRecognition', 'webkitSpeechRecognition'].forEach(function (k) { try { delete window[k]; } catch (e) { /* fixed */ } window[k] = undefined; }); };
      if (store('tv.nospeech') === '1') none();
      else if (Real) {
        var Wrapped = function () {
          var r = new Real();
          r.addEventListener('error', function (e) {
            if (e.error !== 'service-not-allowed') return;
            e.stopImmediatePropagation();
            var q = document.getElementById('q');
            store('tv.nospeech', '1'); store('tv.draft', q && q.value ? q.value : null);
            post({ t: 'noSpeech' });
          });
          return r;
        };
        window.SpeechRecognition = window.webkitSpeechRecognition = Wrapped;
      }
      window.addEventListener('load', function () {
        var d = store('tv.draft'), n = 0;
        if (!d) return;
        var put = function () { var q = document.getElementById('q'); if (q && !q.value) { q.value = d; q.dispatchEvent(new Event('input')); store('tv.draft', null); } else if (++n < 20) setTimeout(put, 300); };
        put();
      });
    })();

    // ---- "Print / Save as PDF" on a document card: the page prints from inside a small frame, which a web view cannot do
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-fact="print"]') : null;
      var card = b && b.closest('.fcard'), f = card && card.querySelector('iframe');
      if (!f) return;
      e.preventDefault(); e.stopPropagation();
      post({ t: 'printHtml', html: f.srcdoc || '' });
    }, true);

    // ---- files and words handed to the app: a new chat with them ready to send
    window.__trivediShare = function (text, files) {
      var ai = window.trivediAI;   // the website's own way in, when the page has it
      if (ai && ai.shareIn && ai.shareIn(text, files)) return;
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
    // Copy, Share, Report and Ask again under answers
    var extra = function () {
      if (window.trivediAI && window.trivediAI.inApp) return;
      var st = document.createElement('style');
      st.textContent = '.dk .pact,.dk .cdel{opacity:1!important}.tvfind{margin:0 4px 6px;padding:10px 12px;border-radius:10px;border:1px solid #3d3c39;background:#2b2a28;color:#f3f1ea;font:inherit;font-size:16px;min-width:0}'
        + '.tvapp{all:unset;cursor:pointer;margin-left:14px;text-decoration:underline;display:inline-block;min-width:44px;min-height:44px;line-height:44px;text-align:center}';
      document.head.appendChild(st);
      var filter = function () {
        var box = document.querySelector('.tvfind'), want = box ? box.value.trim().toLowerCase() : '';
        document.querySelectorAll('#chats .crow2').forEach(function (r) { var d = !want || r.textContent.toLowerCase().indexOf(want) >= 0 ? '' : 'none'; if (r.style.display !== d) r.style.display = d; });
      };
      var button = function (label, run) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'tvact tvapp'; b.textContent = label; b.onclick = function () { run(b); }; return b;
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
          if (!meta || !(words(msg) || msg.querySelector('.media'))) return;
          if (!meta.querySelector('.tvact')) {
            if (!msg.querySelector('.media')) {
              meta.appendChild(button('Copy', function (b) { post({ t: 'copy', text: words(msg) }); b.textContent = 'Copied'; }));
              meta.appendChild(button('Share', function () { post({ t: 'shareText', text: words(msg) }); }));
            }
            meta.appendChild(button('Report', function () { post({ t: 'report', text: words(msg) }); }));
          }
          var again = meta.querySelector('.tvagain');
          if (i === all.length - 1 && !again && !msg.querySelector('.media')) {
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
      draw();
    };
    if (document.body) extra(); else document.addEventListener('DOMContentLoaded', extra);
  }
})();
