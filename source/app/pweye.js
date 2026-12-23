/* Show / hide password (owner, Dec 22 2026): an eye button at the right end of EVERY password box, the same on every Trivedi page.
   One file, no settings: include it with <script src="/pweye.js" defer></script> (PdfStudio and Store POS carry their own copy of this same file).
   It never moves, wraps or replaces the box (pages redraw themselves and read their own boxes); the button sits on top of the box's right end.
   The box goes back to dots when its form is sent, when it loses the page (tab hidden), and after 30 seconds. Nothing is stored or sent. */
(function () {
  'use strict';
  if (window.__pwEye) return; window.__pwEye = true;
  var EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  var OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.7 8.5 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  var items = [];   // {box, btn, timer}
  // The rules are doubled and !important so a page's own button styles (dialogs, tables, phone layouts) cannot resize, move or paint the eye.
  var css = document.createElement('style');
  // :not(#_) adds the weight of an id, so even a page's "#dialog button { ... !important }" or ".login button" cannot restyle the eye.
  var B = 'button.pw-eye.pw-eye:not(#_):not(#__)';
  css.textContent = B + '{position:absolute!important;z-index:2!important;align-items:center!important;justify-content:center!important;align-self:auto!important;grid-area:auto!important;box-sizing:border-box!important;right:auto!important;bottom:auto!important;margin:0!important;padding:0!important;border:0!important;border-radius:8px!important;background:transparent!important;box-shadow:none!important;text-shadow:none!important;text-transform:none!important;letter-spacing:normal!important;font:400 0/0 sans-serif!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;flex:none!important;order:0!important;transform:none!important;translate:none!important;scale:none!important;rotate:none!important;filter:none!important;animation:none!important;transition:none!important;float:none!important;line-height:1!important;visibility:inherit!important;opacity:.62!important;outline:0!important;cursor:pointer!important;-webkit-appearance:none!important;appearance:none!important;-webkit-tap-highlight-color:transparent;touch-action:manipulation}' +
    B + ':hover,' + B + ':focus-visible{opacity:1!important}' + B + ':focus-visible{outline:2px solid currentColor!important;outline-offset:-4px!important}' + B + '[aria-pressed="true"]{opacity:.95!important}' +
    B + '::before,' + B + '::after{content:none!important;display:none!important}' +
    B + ' svg{display:block!important;width:20px!important;height:20px!important;min-width:20px!important;margin:0!important;padding:0!important;flex:none!important;fill:none!important;pointer-events:none}' +
    B + '[aria-pressed="false"] svg+svg,' + B + '[aria-pressed="true"] svg:first-child{display:none!important}input[data-pw-eye]::-ms-reveal{display:none}';
  (document.head || document.documentElement).appendChild(css);

  // A page may style password boxes by their type (input[type=password] / input[type=text]); while shown, the box keeps the look it had with dots.
  var LOOK = ['padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius', 'background-color', 'color', 'font-size', 'font-weight', 'text-align', 'width', 'height'];
  function look(box) { var c = getComputedStyle(box); return LOOK.map(function (p) { return c.getPropertyValue(p); }); }
  function keepLook(it, before) {
    var after = look(it.box); it.kept = [];
    LOOK.forEach(function (p, i) { if (after[i] !== before[i]) { it.kept.push([p, it.box.style.getPropertyValue(p), it.box.style.getPropertyPriority(p)]); it.box.style.setProperty(p, before[i], 'important'); } });
  }
  function hide(it) {
    clearTimeout(it.timer);
    if (!it.shown && it.box.type === 'password') { draw(it); return; }
    var ours = it.shown; it.shown = false;
    if (it.box.type !== 'password') { try { it.box.type = 'password'; } catch (e) { /* none */ } }
    (it.kept || []).forEach(function (k) { if (k[1]) it.box.style.setProperty(k[0], k[1], k[2]); else it.box.style.removeProperty(k[0]); }); it.kept = [];
    // a page may have changed autocomplete while the box was plain text: put back what it said, so password managers see no difference
    if (ours) { if (it.ac === null) it.box.removeAttribute('autocomplete'); else it.box.setAttribute('autocomplete', it.ac); }
    draw(it);
  }
  function show(it) {
    var before = look(it.box), ac = it.box.getAttribute('autocomplete');
    try { it.box.type = 'text'; } catch (e) { return; }
    it.ac = ac; it.shown = true; keepLook(it, before);
    it.box.setAttribute('autocapitalize', 'off'); it.box.setAttribute('autocorrect', 'off'); it.box.setAttribute('spellcheck', 'false');
    clearTimeout(it.timer); it.timer = setTimeout(function () { hide(it); }, 30000);
    draw(it);
  }
  function hideAll(test) { items.forEach(function (x) { if (!test || test(x)) hide(x); }); }
  function draw(it) {   // only attributes change: the page's own watchers of new or removed parts see nothing
    var on = it.box.type !== 'password';   // also true when the page shows it itself (a "Show password" tick box)
    it.btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    it.btn.setAttribute('aria-label', on ? 'Hide password' : 'Show password'); it.btn.title = on ? 'Hide password' : 'Show password';
  }
  // A button inside a <label> would join the box's spoken name ("Password Show password"): name the box from the label's own words.
  function name(it) {
    var b = it.box, l = it.btn.parentNode;
    while (l && l.tagName !== 'LABEL') l = l.parentNode;
    if (!l || b.hasAttribute('aria-labelledby') || (b.hasAttribute('aria-label') && b.getAttribute('aria-label') !== it.named)) return;
    var words = l.textContent.replace(/\s+/g, ' ').trim();
    if (words && words !== it.named) { it.named = words; b.setAttribute('aria-label', words); }
  }
  // inline and !important: nothing in a page's style sheet can outrank where the eye is put or how big it is
  function set(st, p, v) { if (st.getPropertyValue(p) !== v) st.setProperty(p, v, 'important'); }
  function place(it) {
    var b = it.box, btn = it.btn;
    if (it.shown && b.type === 'password') hide(it);   // the page put the dots back itself
    else if ((btn.getAttribute('aria-pressed') === 'true') !== (b.type !== 'password')) draw(it);
    if (!b.offsetWidth || !b.offsetHeight) { set(btn.style, 'display', 'none'); return; }
    if (btn.parentNode !== b.parentNode) b.parentNode.insertBefore(btn, b.nextSibling);   // the page moved its box
    var par = b.parentNode; if (par.nodeType === 1 && getComputedStyle(par).position === 'static') par.style.position = 'relative';
    var cs = getComputedStyle(b), rtl = cs.direction === 'rtl';
    var h = b.offsetHeight, size = Math.max(28, Math.min(44, h));
    set(btn.style, 'display', 'flex'); set(btn.style, 'width', size + 'px'); set(btn.style, 'height', size + 'px');
    set(btn.style, 'color', cs.color);
    if (!btn.style.left) { set(btn.style, 'left', '0px'); set(btn.style, 'top', '0px'); }
    // measured correction: right wherever the containing block is (labels, table cells, flex rows, dialogs, scrolled sheets)
    var br = b.getBoundingClientRect(), now = btn.getBoundingClientRect();
    var k = b.offsetWidth ? br.width / b.offsetWidth : 1; if (!(k > 0.2)) k = 1;   // a dialog that is still growing in
    var dx = ((rtl ? br.left + 2 * k : br.right - (size + 2) * k) - now.left) / k;
    var dy = (br.top + br.height / 2 - (now.top + now.height / 2)) / k;
    if (Math.abs(dx) > 0.6) set(btn.style, 'left', Math.round(parseFloat(btn.style.left) + dx) + 'px');
    if (Math.abs(dy) > 0.6) set(btn.style, 'top', Math.round(parseFloat(btn.style.top) + dy) + 'px');
    var side = rtl ? 'padding-left' : 'padding-right', want = size + 6;   // typed text never runs under the eye
    if (parseFloat(cs.getPropertyValue(side)) < want - 0.5) {
      var w = b.offsetWidth; b.style.setProperty(side, want + 'px', 'important');
      if (b.offsetWidth > w && cs.boxSizing !== 'border-box') { b.style.boxSizing = 'border-box'; }   // the box must not grow wider than the page made it
    }
    name(it);
  }
  function add(box) {
    if (box.__pwEye || box.hasAttribute('data-no-eye') || box.type !== 'password') return;
    if (box.getAttribute('inputmode') === 'numeric') return;   // a PIN: short, typed at a counter or a guest-facing tablet, so it always stays dots
    var par = box.parentNode; if (!par) return;
    box.setAttribute('data-pw-eye', '1');
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'pw-eye'; btn.setAttribute('data-pw-eye-btn', '1'); btn.innerHTML = EYE + OFF;
    var it = { box: box, btn: btn, timer: 0, shown: false }; box.__pwEye = it;
    btn.addEventListener('mousedown', function (e) { e.preventDefault(); });   // the box keeps the cursor
    btn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var s = box.selectionStart, en = box.selectionEnd, had = document.activeElement === box;
      if (box.type !== 'password') hide(it); else show(it);
      try { if (had && s != null) box.setSelectionRange(s, en); } catch (x) { /* none */ }
    });
    par.insertBefore(btn, box.nextSibling);
    items.push(it); draw(it); place(it);
    box.addEventListener('focus', function () { name(it); });
    if (box.form && !box.form.__pwEyeForm) { box.form.__pwEyeForm = true; box.form.addEventListener('submit', function (e) { var f = e.currentTarget; hideAll(function (x) { return x.box.form === f; }); }, true); }
    if (window.ResizeObserver) { try { var ro = new ResizeObserver(later); ro.observe(box); ro.observe(par); it.ro = ro; } catch (e) { /* none */ } }
  }
  function drop(i) { var it = items[i]; clearTimeout(it.timer); hide(it); if (it.ro) it.ro.disconnect(); if (it.btn.parentNode) it.btn.parentNode.removeChild(it.btn); it.box.__pwEye = null; it.box.removeAttribute('data-pw-eye'); items.splice(i, 1); }
  var queued = false;
  function scan() {
    queued = false;
    for (var i = items.length - 1; i >= 0; i--) { if (!items[i].box.isConnected || !items[i].btn.isConnected) drop(i); }
    var all = document.querySelectorAll('input[type="password"]'); for (var j = 0; j < all.length; j++) add(all[j]);
    document.querySelectorAll('[data-pw-eye-btn]').forEach(function (b) { if (!items.some(function (x) { return x.btn === b; })) b.remove(); });   // a page that copied its own HTML
    items.forEach(place);
  }
  function later() { if (!queued) { queued = true; (window.requestAnimationFrame || setTimeout)(scan, 16); } }
  function ours(n) { return n && n.nodeType === 1 && n.hasAttribute('data-pw-eye-btn'); }
  function start() {
    scan();
    new MutationObserver(function (ms) { for (var i = 0; i < ms.length; i++) { if (!ours(ms[i].target)) { later(); return; } } })
      .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'hidden', 'class', 'style', 'open'] });
    addEventListener('keydown', function (e) { if (e.key === 'Enter' && ours(e.target)) e.stopPropagation(); }, true);   // Enter on the eye presses the eye, not a dialog's main button
    addEventListener('resize', later); addEventListener('load', later); document.addEventListener('toggle', later, true);
    document.addEventListener('animationend', later, true); document.addEventListener('transitionend', later, true);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(later);
    // Boxes that are not in a <form> are "sent" by a button or the Enter key: back to dots before the page reads them.
    document.addEventListener('click', function (e) { var t = e.target && e.target.closest && e.target.closest('button, [data-act], input[type="submit"], input[type="button"]'); if (t && !ours(t)) hideAll(function (x) { return x.shown && !x.box.form; }); }, true);
    document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target && e.target.__pwEye && !e.target.form) hide(e.target.__pwEye); }, true);
    document.addEventListener('visibilitychange', function () { if (document.hidden) hideAll(); });
    addEventListener('pagehide', function () { hideAll(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
