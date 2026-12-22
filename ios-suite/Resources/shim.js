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

  // the website's own account button would offer Hotel Desk, Store POS and its own Sign out; the app has its own bars
  function style() {
    var s = document.createElement('style');
    s.textContent = '[data-account-bar]{display:none!important}';
    (document.head || document.documentElement).appendChild(s);
  }
  if (document.head) style(); else document.addEventListener('DOMContentLoaded', style);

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
