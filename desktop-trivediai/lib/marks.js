'use strict';
// Numbered badges on the screenshot (icons, 0.6.2). The model gets the same numbers as in ELEMENTS, so it can match an icon it sees to [n].
// drawMarks / clearMarks run INSIDE the page (turned into text and run with executeJavaScript), so they must not use anything outside themselves.
// The badges sit in one top-layer box that takes no mouse events and does not move the page. They are removed again right after the picture is taken.
function drawMarks(opts) {
  opts = opts || {};
  var MAX = opts.max || 60, doc = document, ID = 'tai-marks-overlay';
  var prev = doc.getElementById(ID); if (prev) prev.remove();
  function deepAll(root, out) {
    out = out || [];
    var all = root.querySelectorAll('[data-tai]');
    for (var i = 0; i < all.length; i++) out.push(all[i]);
    var any = root.querySelectorAll('*');
    for (var j = 0; j < any.length; j++) if (any[j].shadowRoot) deepAll(any[j].shadowRoot, out);
    return out;
  }
  var vw = window.innerWidth, vh = window.innerHeight, items = [];
  deepAll(doc).forEach(function (el) {
    var r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.right <= 0 || r.top >= vh || r.left >= vw) return;
    if (el.hasAttribute('data-tai-secret')) return;
    items.push({ n: Number(el.getAttribute('data-tai')), un: el.hasAttribute('data-tai-un'), r: r });
  });
  items.sort(function (a, b) { return (b.un ? 1 : 0) - (a.un ? 1 : 0) || a.n - b.n; });
  items = items.slice(0, MAX);
  if (!items.length) return 0;
  var box = doc.createElement('div');
  box.id = ID; box.setAttribute('aria-hidden', 'true');
  box.setAttribute('style', 'position:fixed;left:0;top:0;width:0;height:0;overflow:visible;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:0;contain:none;');
  items.forEach(function (it) {
    var b = doc.createElement('div'); b.textContent = String(it.n);
    var x = Math.max(0, Math.min(vw - 18, it.r.left)), y = Math.max(0, Math.min(vh - 14, it.r.top));
    b.setAttribute('style', 'position:absolute;left:' + Math.round(x) + 'px;top:' + Math.round(y) + 'px;background:#ffeb3b;color:#000;font:bold 11px/13px Arial,sans-serif;padding:0 3px;border:1px solid #000;border-radius:3px;pointer-events:none;user-select:none;white-space:nowrap;');
    box.appendChild(b);
  });
  (doc.body || doc.documentElement).appendChild(box);
  var gone = function () { var o = doc.getElementById(ID); if (o) o.remove(); window.removeEventListener('pagehide', gone); };
  window.addEventListener('pagehide', gone);
  setTimeout(gone, 5000);   // safety: never left on the page
  return new Promise(function (res) { setTimeout(function () { res(items.length); }, 90); });   // let the page paint them
}
function clearMarks() {
  var o = document.getElementById('tai-marks-overlay'); if (o) o.remove();
  return true;
}
module.exports = { drawMarks, clearMarks };
