/* Show / hide password (owner, Dec 22 2026): an eye button at the right end of EVERY password box, the same on every Trivedi page.
   One file, no settings: include it with <script src="/pweye.js" defer></script> (PdfStudio and Store POS carry their own copy of this same file).
   It never moves, wraps or replaces the box (pages redraw themselves and read their own boxes); the button sits on top of the box's right end.
   The box goes back to dots when its form is sent, when it loses the page (tab hidden), and after 30 seconds. Nothing is stored or sent. */
(function () {
  'use strict';
  if (window.__pwEye) return; window.__pwEye = true;
  var EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  var OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.7 8.5 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.200 4.200"/></svg>';
  var items = [];   // {box, btn, timer}
  var css = document.createElement('style');
  css.textContent = '.pw-eye{position:absolute;z-index:2;display:flex;align-items:center;justify-content:center;width:40px;height:40px;margin:0;padding:0;border:0;border-radius:8px;background:transparent;color:inherit;opacity:.62;cursor:pointer;-webkit-tap-highlight-color:transparent;box-shadow:none;min-width:0;min-height:0}' +
    '.pw-eye:hover,.pw-eye:focus-visible{opacity:1}.pw-eye:focus-visible{outline:2px solid currentColor;outline-offset:-4px}.pw-eye[aria-pressed="true"]{opacity:.95}input[data-pw-eye]::-ms-reveal{display:none}';
  (document.head || document.documentElement).appendChild(css);

  function hide(it) { if (it.box.type !== 'password') { try { it.box.type = 'password'; } catch (e) { /* none */ } } clearTimeout(it.timer); draw(it); }
  function draw(it) {
    var on = it.box.type !== 'password';
    it.btn.innerHTML = on ? OFF : EYE; it.btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    it.btn.setAttribute('aria-label', on ? 'Hide password' : 'Show password'); it.btn.title = on ? 'Hide' : 'Show';
  }
  function place(it) {
    var b = it.box, p = b.offsetParent;
    if (!p || !b.offsetWidth) { it.btn.style.display = 'none'; return; }
    if (it.btn.offsetParent !== p && it.btn.parentNode !== b.parentNode) return;
    if ((it.btn.getAttribute('aria-pressed') === 'true') !== (b.type !== 'password')) draw(it);   // the page showed or hid it itself (a "Show password" tick box)
    var h = b.offsetHeight, size = Math.max(28, Math.min(44, h)), bp = it.btn.offsetParent || p, dx, dy;
    // the box's place measured from the button's own positioned parent
    var br = b.getBoundingClientRect(), pr = bp.getBoundingClientRect();
    dx = br.left - pr.left - bp.clientLeft + bp.scrollLeft; dy = br.top - pr.top - bp.clientTop + bp.scrollTop;
    var rtl = getComputedStyle(b).direction === 'rtl';
    it.btn.style.display = 'flex'; it.btn.style.width = size + 'px'; it.btn.style.height = size + 'px';
    it.btn.style.top = Math.round(dy + (h - size) / 2) + 'px';
    it.btn.style.left = Math.round(rtl ? dx + 2 : dx + b.offsetWidth - size - 2) + 'px';
    it.btn.style.color = getComputedStyle(b).color;
    var pad = size + 6 + 'px'; if (rtl) { if (b.style.paddingLeft !== pad) b.style.paddingLeft = pad; } else if (b.style.paddingRight !== pad) b.style.paddingRight = pad;
  }
  function add(box) {
    if (box.hasAttribute('data-pw-eye') || box.hasAttribute('data-no-eye') || box.type !== 'password') return;
    var par = box.parentNode; if (!par) return;
    box.setAttribute('data-pw-eye', '1');
    if (getComputedStyle(par).position === 'static') par.style.position = 'relative';
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'pw-eye'; btn.setAttribute('data-pw-eye-btn', '1');
    var it = { box: box, btn: btn, timer: 0 };
    btn.addEventListener('mousedown', function (e) { e.preventDefault(); });   // the box keeps the cursor
    btn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var show = box.type === 'password', s = box.selectionStart, en = box.selectionEnd;
      try { box.type = show ? 'text' : 'password'; } catch (x) { return; }
      if (show) { box.setAttribute('autocapitalize', 'off'); box.setAttribute('autocorrect', 'off'); box.setAttribute('spellcheck', 'false'); }
      clearTimeout(it.timer); if (show) it.timer = setTimeout(function () { hide(it); }, 30000);
      draw(it); try { if (document.activeElement === box && s != null) box.setSelectionRange(s, en); } catch (x) { /* none */ }
    });
    if (box.nextSibling) par.insertBefore(btn, box.nextSibling); else par.appendChild(btn);
    items.push(it); draw(it); place(it);
    if (box.form && !box.form.__pwEye) { box.form.__pwEye = true; box.form.addEventListener('submit', function () { items.forEach(function (x) { if (x.box.form === box.form) hide(x); }); }, true); }
    if (window.ResizeObserver) { try { new ResizeObserver(function () { place(it); }).observe(box); } catch (e) { /* none */ } }
  }
  var queued = false;
  function scan() {
    queued = false;
    for (var i = items.length - 1; i >= 0; i--) { var it = items[i]; if (!it.box.isConnected) { clearTimeout(it.timer); if (it.btn.parentNode) it.btn.parentNode.removeChild(it.btn); items.splice(i, 1); } else if (!it.btn.isConnected) { it.box.removeAttribute('data-pw-eye'); items.splice(i, 1); } }
    var all = document.querySelectorAll('input[type="password"]:not([data-pw-eye])'); for (var j = 0; j < all.length; j++) add(all[j]);
    document.querySelectorAll('[data-pw-eye-btn]').forEach(function (b) { if (!items.some(function (x) { return x.btn === b; })) b.remove(); });   // a page that copied its own HTML
    items.forEach(place);
  }
  function later() { if (!queued) { queued = true; (window.requestAnimationFrame || setTimeout)(scan, 16); } }
  function start() {
    scan();
    new MutationObserver(function (ms) { for (var i = 0; i < ms.length; i++) { var t = ms[i].target; if (!(t.nodeType === 1 && t.hasAttribute && t.hasAttribute('data-pw-eye-btn')) && !(t.parentNode && t.parentNode.hasAttribute && t.parentNode.hasAttribute('data-pw-eye-btn'))) { later(); return; } } })
      .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'hidden', 'class', 'style', 'open'] });
    addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target && e.target.hasAttribute && e.target.hasAttribute('data-pw-eye-btn')) e.stopPropagation(); }, true);   // Enter on the eye presses the eye, not a dialog's main button
    addEventListener('resize', later); addEventListener('load', later); document.addEventListener('toggle', later, true);
    document.addEventListener('visibilitychange', function () { if (document.hidden) items.forEach(hide); });
    addEventListener('pagehide', function () { items.forEach(hide); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
