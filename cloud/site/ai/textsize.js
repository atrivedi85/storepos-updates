/* iPhone large text (Dynamic Type, Dec 21 2026). Safari and the iPhone app do not grow a web page when the person makes text bigger in
   Settings; the font keyword -apple-system-body does follow it. We read that size and set the page's root size from it: the phone screens
   use rem, so everything written grows together. 17 is iPhone's normal body size = our normal 16. Android grows text by itself. */
(function () {
  'use strict';
  var iOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  var root = document.documentElement;
  function rootSize(apple) { return Math.max(14, Math.min(28, apple * 16 / 17)); }   // no smaller than 14, no bigger than 28 (the biggest still fits a 360 wide screen)
  function apply() {
    if (!iOS || !document.body) return;
    var p = document.createElement('span'); p.style.font = '-apple-system-body'; p.textContent = 'a'; document.body.appendChild(p);
    var n = parseFloat(getComputedStyle(p).fontSize); p.remove();
    if (!n) return;
    var px = rootSize(n); root.style.fontSize = px + 'px'; root.classList.toggle('bigtext', px >= 20);
  }
  window.TaiText = { apply: apply, rootSize: rootSize };
  apply();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) apply(); });   // changed in Settings, then came back
})();
