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
    // sign-in: no floating box; the fields sit on the app's background under the app's mark and name
    signinPaths: /^\/(signin|signup|books\/login|books\/invite)\/?$/,
    signin: 'html,body{background:#101217!important;margin:0}body{min-height:100vh!important;display:grid!important;align-content:center!important;justify-items:center!important;box-sizing:border-box;padding:24px 20px!important}'
      + 'form.card{background:transparent!important;box-shadow:none!important;padding:0!important;width:min(360px,100%)!important}'
      + '.card .brand{flex-direction:column!important;align-items:center!important;text-align:center;gap:14px!important;margin:0 0 20px!important}'
      + '.card .brand::before{content:"";width:72px;height:72px;border-radius:20px;background:#1a1d25 center/56px no-repeat url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'168 176 688 686\'%3E%3Crect x=\'168\' y=\'176\' width=\'688\' height=\'464\' rx=\'72\' fill=\'%23fff\'/%3E%3Cpath d=\'M344 262h336v92H563v202H461V354H344z\' fill=\'%231f5fbf\'/%3E%3Crect x=\'168\' y=\'704\' width=\'168\' height=\'158\' rx=\'40\' fill=\'%231e9e5a\'/%3E%3Crect x=\'428\' y=\'704\' width=\'168\' height=\'158\' rx=\'40\' fill=\'%237c5cff\'/%3E%3Crect x=\'688\' y=\'704\' width=\'168\' height=\'158\' rx=\'40\' fill=\'%23ffc531\'/%3E%3C/svg%3E")}'
      // (img.tv-mark and .toapp are on the neutral "Sign in to Trivedi" card, branch unified-signin: the app's mark takes their place)
      + '.card .brand .mark,.card .brand img.tv-mark,.card .toapp{display:none!important}'
      + '.card .brand-name{font-size:0!important;color:#eceef3!important}.card .brand-name::after{content:"Trivedi";font:500 28px/1.2 -apple-system,system-ui,sans-serif}'
      + '.card .brand-co{max-width:none!important;white-space:normal!important;font-size:14px!important;color:#99a1b0!important;margin-top:6px}'
      + '.card input:not(.check){min-height:52px;border-radius:12px!important;border:1px solid #333845!important;background:#191c23!important;color:#eceef3!important;padding:0 14px!important;font-size:16px!important;box-sizing:border-box}'
      + '.card input:not(.check):focus{outline:2px solid #f2b84b!important;outline-offset:-1px}'
      + '.card .field{font-size:13px!important;color:#99a1b0!important;margin-top:14px!important}'
      + '.card .btn.primary{min-height:52px;border-radius:12px!important;background:#f2b84b!important;border-color:#f2b84b!important;color:#231800!important;font-size:16px!important;font-weight:600}'
      + '.card .tip{text-align:center;font-size:14px!important;line-height:2;color:#99a1b0!important}.card .tip .link{font-size:14px!important;color:#f2b84b!important}',
    // Ledger Desk on a phone: its own four sections move to the top (in place of a header row that only held search),
    // so there is one bar at the bottom, the app's. Search stays, as a button at the end of that row.
    ledger: '@media (max-width:760px){.workspace-top{display:none!important}.shell{grid-template-rows:auto minmax(0,1fr)!important}'
      + '.mobile-nav{grid-row:1!important;grid-template-columns:repeat(4,auto) 44px!important;justify-content:space-between;padding:6px 8px!important;border-top:0!important;border-bottom:1px solid var(--workspace-edge)!important}'
      + '.workspace{grid-row:2!important}#ledgerSidebar{top:56px!important;bottom:0!important}.nav-backdrop{inset:56px 0 0!important}'
      + '.mobile-nav button{min-height:44px!important;border-radius:12px!important;padding:5px 8px!important}'
      + '.mobile-nav .tv-search::before{content:"";width:20px;height:20px;background:currentColor;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'black\' stroke-width=\'2\' stroke-linecap=\'round\'%3E%3Ccircle cx=\'10.5\' cy=\'10.5\' r=\'6\'/%3E%3Cpath d=\'M15 15l5 5\'/%3E%3C/svg%3E") center/contain no-repeat}}',
    ai: '.dk .top{padding-right:10px!important}',
    // PdfStudio's phone home: its tabs move under its header; its first tab is called "Start" so there are not two "Home"s
    // its home is dark but its header bar is white on the web: in the app the header matches the home, and shows the name
    pdf: 'body.mhome #topbar{background:#1f2335!important;border-bottom-color:#2e3450!important}body.mhome #topbar .tb,body.mhome #topbar .tb svg{color:#e6e8f0!important;stroke:#e6e8f0}'
      + 'body.mhome #topbar .brand span{display:inline!important;color:#e6e8f0}'
      + '.mh-nav{top:0!important;bottom:auto!important;border-top:0!important;border-bottom:1px solid var(--line);padding-bottom:0!important}'
      + '.mh-nav button{flex-direction:row!important;justify-content:center;min-height:48px!important;gap:6px!important;padding:4px!important;font-size:13px!important}.mh-nav svg{width:18px!important;height:18px!important}'
      + '.mh-nav [data-nav=home] span{font-size:0}.mh-nav [data-nav=home] span::after{content:"Start";font-size:13px}'
      + '.mh-scroll{padding-top:58px!important;padding-bottom:96px!important}.mh-fab{bottom:16px!important}.mh-fabmenu{bottom:88px!important}'
  };
  // (a demo page of a test build stands in for the app's own page)
  var path = location.pathname.replace(/demo$/, '');
  var signIn = SKIN.signinPaths.test(path);
  function skinFor() {
    if (signIn) return SKIN.always + SKIN.signin;
    if (SKIN.sitePaths.test(path)) return SKIN.always + SKIN.site;
    return SKIN.always + (tool === 'ledger' || tool === 'ai' || tool === 'pdf' ? SKIN[tool] : '');
  }
  function style() {
    var s = document.createElement('style');
    s.textContent = skinFor();
    (document.head || document.documentElement).appendChild(s);
    if (tool !== 'ledger') return;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', searchButton); else searchButton();
  }
  // the Ledger Desk header held the quick search: keep it reachable
  function searchButton() {
    var nav = document.getElementById && document.getElementById('mobileNav'), real = nav && document.getElementById('workspaceSearch');
    if (!real || nav.querySelector('.tv-search')) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'tv-search'; b.setAttribute('aria-label', 'Quick search');
    b.onclick = function () { real.click(); };
    nav.appendChild(b);
  }
  if (document.head) style(); else document.addEventListener('DOMContentLoaded', style);

  // App Store rule: no mention of other phone platforms. CSS hides the links; these words have to be taken out of My account.
  if (/^\/account\/?$/.test(path)) {
    var plain = function () {
      document.querySelectorAll('.apsub').forEach(function (n) { var t = n.textContent.replace(/\s*Also an Android app\.?/i, ''); if (t !== n.textContent) n.textContent = t; });
    };
    document.addEventListener('DOMContentLoaded', function () { plain(); new MutationObserver(plain).observe(document.body, { childList: true, subtree: true }); });
  }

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
