/* Put into our own pages (trivedipos.com, top frame only) before they run, by the Trivedi iPhone / iPad app. It gives the pages the things a
   web view does not do by itself (printing, PdfStudio's save / share / print calls, files shared into TrivediAI) and a few things a finger
   needs. Kept in step with the Android app's android-suite/app/src/main/assets/shim.js. Downloads need nothing here: iOS handles them.
   window.__trivediTool is set just before this file: "ledger", "pdf", "ai" or "page". */
(function () {
  'use strict';
  try {
    if (window.top !== window || window.__trivediShim || !window.webkit.messageHandlers.trivedi) return;
    if (location.protocol !== 'https:' || !/^(www\.)?trivedipos\.com$/.test(location.hostname)) return;
  } catch (e) { return; }
  window.__trivediShim = true;
  var tool = window.__trivediTool || 'page';
  var post = function (o) { try { window.webkit.messageHandlers.trivedi.postMessage(o); } catch (e) { /* app closing */ } };

  // the website's own account button would offer Hotel Desk, Store POS and its own Sign out; the app has its own tab bar.
  // On My account and the privacy pages the app has a Back bar, so the website's header and footer are left out.
  var signIn = /^\/(signin|signup|books\/login)\/?$/.test(location.pathname);
  function style() {
    var s = document.createElement('style');
    s.textContent = '[data-account-bar]{display:none!important}';
    if (tool === 'page' && !signIn) s.textContent += 'header.top,body>footer,footer.foot{display:none!important}';
    if (signIn) s.textContent +=
      // one calm "Sign in to Trivedi" screen on the app's background, not a small card from Ledger Desk
      ':root{--side:#0F1522!important;--bg:#0F1522!important;--panel:#182032!important;--panel-2:#232E46!important;--line:#2E3A54!important;--ink:#F1F4F9!important;--muted:#9EABC2!important;--side-muted:#9EABC2!important;--accent:#F4B942!important;--accent-ink:#231800!important;--accent-soft:#232E46!important}'
      + 'html,body{background:#0F1522!important}body{display:block!important;padding:24px 20px!important;font-family:-apple-system,system-ui,sans-serif!important}'
      + '.card{background:transparent!important;box-shadow:none!important;padding:0!important;margin:4vh auto 0!important;width:100%!important;max-width:400px!important}'
      + '.brand{flex-direction:column!important;text-align:center!important;gap:6px!important;margin-bottom:24px!important}.brand .mark{display:none!important}'
      + '.brand::before{content:"";width:72px;height:72px;margin-bottom:10px;background:url(' + (window.__trivediMark || '') + ') center/contain no-repeat}'
      + '.brand-name{font-size:0!important}.brand-name::after{content:"Sign in to Trivedi";font-size:24px;font-weight:700}'
      + '.brand-co{max-width:none!important;white-space:normal!important;font-size:15px!important}'
      + '.card .field{margin-top:16px!important;font-size:13px!important}.card input:not(.check){background:#182032!important;color:#F1F4F9!important;border:1px solid #2E3A54!important;border-radius:12px!important;padding:13px 14px!important;font-size:17px!important}'
      + '.card input:focus{border-color:#F4B942!important;outline:none!important}.card .btn{border-radius:12px!important;min-height:50px!important;font-size:17px!important}'
      + '.tip,.tip .link{font-size:15px!important;line-height:2.2!important}.err:empty{min-height:0!important}';
    (document.head || document.documentElement).appendChild(s);
  }
  if (document.head) style(); else document.addEventListener('DOMContentLoaded', style);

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
      var st = document.createElement('style');
      st.textContent = '.dk .pact,.dk .cdel{opacity:1!important}.tvfind{margin:0 4px 6px;padding:10px 12px;border-radius:10px;border:1px solid #3d3c39;background:#2b2a28;color:#f3f1ea;font:inherit;font-size:16px;min-width:0}'
        + '.tvact{all:unset;cursor:pointer;margin-left:14px;text-decoration:underline;display:inline-block;min-width:44px;min-height:44px;line-height:44px;text-align:center}';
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
