/* Put into our own pages (trivedipos.com, top frame only) before they run, by the Trivedi Android app. It gives the pages the things a phone's
   web view does not do by itself: saving files made in the page, printing, reading aloud, and PdfStudio's save / share / print calls.
   window.__trivediTool is set just before this file: "ledger", "pdf", "ai" or "page". */
(function () {
  'use strict';
  try { if (window.top !== window || window.__trivediShim || !window.TrivediNative) return; } catch (e) { return; }
  window.__trivediShim = true;
  var tool = window.__trivediTool || 'page';
  // The phone had the separate TrivediAI app: its switches (kept on the phone) become the website's own, once, never over a newer choice.
  try {
    var old = window.__trivediOld;
    if (old && !window.localStorage.getItem('tai.fromApp')) {
      for (var k in old) if (window.localStorage.getItem(k) === null) window.localStorage.setItem(k, old[k]);
      window.localStorage.setItem('tai.fromApp', '1');
    }
  } catch (e) { /* storage not available: the website's defaults */ }
  var post = function (o) { try { window.TrivediNative.postMessage(JSON.stringify(o)); } catch (e) { /* app closing */ } };

  // ---- TrivediAI's own bottom tabs (the website's look.js and My code page). The page may ask for two things and nothing else:
  //   window.trivediApp.showApps()            open the app's "Apps" list (no arguments)
  //   window.trivediApp.pageTabs(true/false)  the page's own tabs, with an "Apps" button at the end, are showing or not
  // While they show, the app takes its own slim "Apps" row away on a phone (never two bottom bars). A page that never calls pageTabs (the
  // website before Dec 30 2026, Ledger Desk, PdfStudio) keeps the row. The app also asks each newly loaded page (window.__trivediTabs),
  // so a page without tabs always gets the row back.
  if (tool === 'ai') {
    var app = window.trivediApp || (window.trivediApp = {}), tabsOn = false;
    app.showApps = function () { post({ t: 'apps' }); };
    app.pageTabs = function (on) { tabsOn = on === true; post({ t: 'tabs', on: tabsOn }); };
    window.__trivediTabs = function () { return tabsOn; };
  }

  // Turning the phone (or the keyboard coming up) can leave the box being typed in behind the keyboard: bring it back into sight.
  var showTypedBox = function () {
    var e = document.activeElement;
    if (!e || !/^(INPUT|TEXTAREA)$/.test(e.tagName) || !e.getBoundingClientRect) return;
    var r = e.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) e.scrollIntoView({ block: 'center' });
  };
  if (window.addEventListener) window.addEventListener('resize', function () { setTimeout(showTypedBox, 250); });

  // ---- the pages inside the app: no second header and no second bottom bar. Every selector the app touches is in this one list.
  // If the website changes a name, that rule simply does nothing.
  var SKIN = {
    // the website's own account button would offer Hotel Desk, Store POS and its own Sign out; the app has its own menu.
    // Inside the app there is also nothing to download and no "try it free" offer (app store rules): those go too.
    always: '[data-account-bar]{display:none!important}'
      + 'a[href="/ai/android"],a[href="https://trivedipos.com/ai/android"],a[href="/download"],a[href^="/download#"],a[href="https://trivedipos.com/download"],a[href*="atrivedi85/storepos-updates/releases/"]{display:none!important}'
      + '#lockTrial,.mh-trial{display:none!important}',
    // account and privacy pages: the app shows its own back bar, so the website's header (with its links to other products) goes
    site: 'header.top{display:none!important}',
    sitePaths: /^\/(account|delete-account|trivedi-privacy|pdfstudio-privacy|ai-privacy|ai\/privacy)\/?$/,
    // sign-in: no floating box; the fields sit on the app's background under the app's mark and name
    signinPaths: /^\/(signin|signup|books\/login|books\/invite)\/?$/,
    signin: 'html,body{background:#101217!important;margin:0}body{min-height:100vh!important;display:grid!important;align-content:center!important;justify-items:center!important;box-sizing:border-box;padding:24px 20px!important}'
      + 'form.card{background:transparent!important;box-shadow:none!important;padding:0!important;width:min(360px,100%)!important}'
      + '.card .brand{flex-direction:column!important;align-items:center!important;text-align:center;gap:14px!important;margin:0 0 20px!important}'
      + '.card .brand::before{content:"";width:72px;height:72px;border-radius:20px;background:#1a1d25 center/56px no-repeat url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'168 176 688 686\'%3E%3Crect x=\'168\' y=\'176\' width=\'688\' height=\'464\' rx=\'72\' fill=\'%23fff\'/%3E%3Cpath d=\'M344 262h336v92H563v202H461V354H344z\' fill=\'%231f5fbf\'/%3E%3Crect x=\'168\' y=\'704\' width=\'168\' height=\'158\' rx=\'40\' fill=\'%231e9e5a\'/%3E%3Crect x=\'428\' y=\'704\' width=\'168\' height=\'158\' rx=\'40\' fill=\'%237c5cff\'/%3E%3Crect x=\'688\' y=\'704\' width=\'168\' height=\'158\' rx=\'40\' fill=\'%23ffc531\'/%3E%3C/svg%3E")}'
      + '.card .brand .mark{display:none!important}'
      + '.card .brand-name{font-size:0!important;color:#eceef3!important}.card .brand-name::after{content:"Trivedi";font:500 28px/1.2 Roboto,sans-serif}'
      + '.card .brand-co{max-width:none!important;white-space:normal!important;font-size:14px!important;color:#99a1b0!important;margin-top:6px}'
      + '.card input:not(.check){min-height:52px;border-radius:12px!important;border:1px solid #333845!important;background:#191c23!important;color:#eceef3!important;padding:0 14px!important;font-size:16px!important;box-sizing:border-box}'
      + '.card input:not(.check):focus{outline:2px solid #f2b84b!important;outline-offset:-1px}'
      + '.card .field{font-size:13px!important;color:#99a1b0!important;margin-top:14px!important}'
      + '.card .btn.primary{min-height:52px;border-radius:12px!important;background:#f2b84b!important;border-color:#f2b84b!important;color:#231800!important;font-size:16px!important;font-weight:600}'
      + '.card .tip{text-align:center;font-size:14px!important;line-height:2;color:#99a1b0!important}.card .tip .link{font-size:14px!important;color:#f2b84b!important}',
    // Ledger Desk on a phone: its own four sections move to the top (in place of a header row that only held search),
    // so there is one bar at the bottom, the app's. Search stays, as a button at the end of that row.
    ledger: '@media (max-width:760px){.workspace-top{display:none!important}.shell{grid-template-rows:auto minmax(0,1fr)!important}'
      + '.mobile-nav{grid-row:1!important;grid-template-columns:repeat(4,auto) 40px!important;justify-content:space-between;padding:6px 8px!important;border-top:0!important;border-bottom:1px solid var(--workspace-edge)!important}'
      + '.workspace{grid-row:2!important}#ledgerSidebar{top:56px!important;bottom:0!important}.nav-backdrop{inset:56px 0 0!important}'
      + '.mobile-nav button{min-height:44px!important;border-radius:12px!important;padding:5px 2px!important;min-width:44px;overflow:hidden;text-overflow:ellipsis}'
      + '.mobile-nav .tv-search::before{content:"";width:20px;height:20px;background:currentColor;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'black\' stroke-width=\'2\' stroke-linecap=\'round\'%3E%3Ccircle cx=\'10.5\' cy=\'10.5\' r=\'6\'/%3E%3Cpath d=\'M15 15l5 5\'/%3E%3C/svg%3E") center/contain no-repeat}}',
    ai: '.dk .top{padding-right:10px!important}',
    // PdfStudio's phone home: its tabs move under its header; its first tab is called "Start" so there are not two "Home"s
    // its home is dark but its header bar is white on the web: in the app the header matches the home, and shows the name
    pdf: 'body.mhome #topbar{background:#1f2335!important;border-bottom-color:#2e3450!important}body.mhome #topbar .tb,body.mhome #topbar .tb svg{color:#e6e8f0!important;stroke:#e6e8f0}'
      + 'body.mhome #topbar .brand span{display:inline!important;color:#e6e8f0}'
      + '.mh-nav{top:0!important;bottom:auto!important;border-top:0!important;border-bottom:1px solid var(--line);padding-bottom:0!important}'
      + '.mh-nav button{flex-direction:row!important;justify-content:center;min-height:48px!important;gap:6px!important;padding:4px!important;font-size:13px!important}.mh-nav svg{width:18px!important;height:18px!important}'
      + '.mh-nav [data-nav=home] span{font-size:0}.mh-nav [data-nav=home] span::after{content:"Start";font-size:13px}'
      + '.mh-tiles,.mh-tips{scroll-padding:0 16px}'
      + '.mh-scroll{padding-top:58px!important;padding-bottom:96px!important}.mh-fab{bottom:16px!important}.mh-fabmenu{bottom:88px!important}',
    // whose background colour the phone's status bar takes, first one that is showing
    top: { ledger: ['.mobile-nav', '.workspace-top'], ai: ['.dk .top'], pdf: ['#topbar'], page: [] }
  };
  function skinFor(tool, path) {
    if (SKIN.signinPaths.test(path)) return SKIN.always + SKIN.signin;
    if (SKIN.sitePaths.test(path)) return SKIN.always + SKIN.site;
    return SKIN.always + (tool === 'ledger' || tool === 'ai' || tool === 'pdf' ? SKIN[tool] : '');
  }
  window.__trivediSkin = { list: SKIN, cssFor: skinFor };
  var path = (window.location && window.location.pathname) || '/';
  // a demo page of a test build stands in for the app's own page
  path = path.replace(/demo$/, '');
  // ---- a redesigned page says it knows the app; it lays itself out, so the app's changes to its layout are taken back.
  //   Ledger Desk, PdfStudio and TrivediAI put class "inapp" on <html> (TrivediAI also window.trivediAI.inApp);
  //   the one Trivedi sign-in card carries its own T mark (.tv-mark).
  function announced() {
    var h = document.documentElement;
    if (h && h.classList && h.classList.contains('inapp')) return true;
    if (h && h.dataset && h.dataset.inapp) return true;
    if (window.trivediAI && window.trivediAI.inApp) return true;
    return !!(SKIN.signinPaths.test(path) && document.querySelector && document.querySelector('.card .tv-mark'));
  }
  var sheet = null, own = null;   // every page tells the app once, either way, and again if it changes
  function layout() {
    var now = announced();
    if (now === own || !sheet) return;
    own = now;
    sheet.textContent = now ? SKIN.always : skinFor(tool, path);
    var b = now && document.querySelector && document.querySelector('.tv-search'); if (b) b.remove();
    post({ t: 'layout', own: now });
  }
  function style() {
    var s = document.createElement('style');
    s.textContent = skinFor(tool, path);
    (document.head || document.documentElement).appendChild(s);
    sheet = s;
    var ready = function () {
      layout(); if (tool === 'ledger' && !own) searchButton(); watchTop();
      // some pages say so only once their sign-in has been checked
      if (window.MutationObserver && document.documentElement) new MutationObserver(function () { layout(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-inapp'] });
      if (window.addEventListener) { window.addEventListener('trivediai-ready', layout); window.addEventListener('load', layout); }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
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
  // tell the app the colour at the top of the page, so the status bar above it matches and there is no frame
  function watchTop() {
    if (!window.getComputedStyle || !document.querySelector) return;
    var last = '';
    var look = function () {
      // a redesigned Ledger Desk has its sections at the bottom, so only its header counts as the top
      var list = SKIN.sitePaths.test(path) || SKIN.signinPaths.test(path) ? [] : own && tool === 'ledger' ? ['.workspace-top'] : SKIN.top[tool] || [], el = null;
      for (var i = 0; i < list.length && !el; i++) { var x = document.querySelector(list[i]); if (x && x.offsetHeight) el = x; }
      var c = '';
      [el, document.body, document.documentElement].some(function (n) {
        var m = n && /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(window.getComputedStyle(n).backgroundColor);
        if (!m || m[4] === '0') return false;
        c = '#' + [m[1], m[2], m[3]].map(function (v) { return (+v + 256).toString(16).slice(1); }).join('');
        return true;
      });
      if (c && c !== last) { last = c; post({ t: 'chrome', color: c }); }
    };
    [50, 600, 2000, 5000].forEach(function (ms) { setTimeout(look, ms); });
    document.addEventListener('click', function () { setTimeout(look, 350); }, true);
  }
  if (document.head) style(); else document.addEventListener('DOMContentLoaded', style);

  // ---- the phone's Back button: the page closes what is open on top first; false = nothing to close
  window.__trivediBack = function () {
    if (window.trivediAI && window.trivediAI.back) return !!window.trivediAI.back();
    if (window.pdfAndroidBack) return !!window.pdfAndroidBack();
    if (tool !== 'ledger') return false;
    // Ledger Desk's own hook (ledger/app/hooks.js); an older page without it gets the names below
    if (window.ledgerDesk && window.ledgerDesk.ready && window.ledgerDesk.back) return !!window.ledgerDesk.back();
    if (!document.querySelector) return false;
    // without the hook: its sheets (company, add, category, search), its boxes and its More screen
    var d = document.querySelector('dialog[open]');
    if (d) { d.close(); return true; }
    var m = document.querySelector('#modal:not([hidden])');
    if (m) {
      var no = m.querySelector('#cNo,#mCancel,#phClose,#cancel');
      if (no) no.click(); else if (window.ledgerDeskApp) window.ledgerDeskApp.closeModal(); else return false;
      return true;
    }
    var back = document.querySelector('.shell.nav-open #navBackdrop');
    if (back) { back.click(); return true; }
    return false;
  };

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
      var a = window.trivediAI;
      if (a && a.shareIn && a.shareIn(text, files)) return;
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
        if (chats && !document.querySelector('.tvfind') && !document.getElementById('find')) {   // the redesigned page searches by itself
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
