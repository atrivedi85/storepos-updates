'use strict';
// Reads the browser pane's page: visible text plus a numbered list of things you can click or type in.
// extractPageState runs INSIDE the page (it is turned into text and run with executeJavaScript), so it must not use anything outside itself.
function extractPageState(opts) {
  opts = opts || {};
  var MAXEL = 300, MAXTEXT = 6000, doc = document;
  var SENS = new RegExp(opts.sensitive || '$^', 'i');
  var SEL = 'a,button,input,select,textarea,[role=button],[role=link],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=option],[role=radio],[role=combobox],[role=textbox],[role=searchbox],[role=checkbox],[role=switch],[contenteditable=""],[contenteditable=true],summary';
  // Home Assistant (and other modern sites) build pages inside "shadow roots": look inside them too (Dec 18 2026).
  function deepAll(root, sel, out) {
    out = out || [];
    var all = root.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) { var e = all[i]; if (e.matches(sel)) out.push(e); if (e.shadowRoot) deepAll(e.shadowRoot, sel, out); }
    return out;
  }
  var old = deepAll(doc, '[data-tai]');
  for (var i = 0; i < old.length; i++) { old[i].removeAttribute('data-tai'); old[i].removeAttribute('data-tai-secret'); }
  if (!doc.getElementById('tai-secret-style')) {
    var st = doc.createElement('style'); st.id = 'tai-secret-style';
    st.textContent = '[data-tai-secret]{-webkit-text-security:disc !important}';
    (doc.head || doc.documentElement).appendChild(st);
  }
  function clean(s, n) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n || 80); }
  function visible(el) {
    var cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || parseFloat(cs.opacity) === 0) return false;
    if (opts.noLayout) {
      for (var p = el.parentElement; p; p = p.parentElement) { if (p.hidden || window.getComputedStyle(p).display === 'none') return false; }
      return true;
    }
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function labelOf(el) {
    var t = el.getAttribute('aria-label');
    if (!t && el.labels && el.labels.length) t = el.labels[0].textContent;
    var rn = el.getRootNode ? el.getRootNode() : doc; if (!rn || !rn.querySelector) rn = doc;
    if (!t && el.id) { var l = rn.querySelector('label[for="' + String(el.id).replace(/"/g, '') + '"]'); if (l) t = l.textContent; }
    if (!t && el.getAttribute('aria-labelledby')) { var b = rn.querySelector('#' + String(el.getAttribute('aria-labelledby')).replace(/[^A-Za-z0-9_-]/g, '')); if (b) t = b.textContent; }
    var tag = el.tagName.toLowerCase();
    if (!t && tag === 'input' && /^(button|submit|reset)$/i.test(el.type)) t = el.value;
    if (!t && tag !== 'input' && tag !== 'select' && tag !== 'textarea') t = el.textContent;
    if (!t) t = el.getAttribute('title') || el.getAttribute('alt') || '';
    if (!clean(t) && rn && rn.host) { var h = rn.host; t = h.getAttribute('aria-label') || h.getAttribute('label') || h.getAttribute('title') || h.textContent || ''; }   // a button inside a custom element: its words are on the element
    if (!t) { var im = el.querySelector && el.querySelector('img[alt]'); if (im) t = im.getAttribute('alt'); }
    return clean(t, 80);
  }
  var nodes = deepAll(doc, SEL), elements = [], meta = {}, n = 0;
  for (var k = 0; k < nodes.length && n < MAXEL; k++) {
    var el = nodes[k], tag = el.tagName.toLowerCase();
    if (tag === 'input' && el.type === 'hidden') continue;
    if (tag === 'a' && !el.hasAttribute('href') && !el.getAttribute('role')) continue;
    if (!visible(el)) continue;
    n++;
    el.setAttribute('data-tai', String(n));
    var role = el.getAttribute('role'), type = tag === 'input' ? String(el.type || 'text').toLowerCase() : '';
    var kind = tag === 'a' || role === 'link' ? 'link' : tag === 'button' || role === 'button' || (tag === 'input' && /^(button|submit|reset|image)$/.test(type)) ? 'button'
      : tag === 'input' ? 'input' : tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : role ? role : tag === 'summary' ? 'summary' : 'editable';
    var label = labelOf(el), name = el.getAttribute('name') || '', ph = el.getAttribute('placeholder') || '', ac = el.getAttribute('autocomplete') || '';
    var m = { n: n, tag: tag, type: type, name: name, id: el.id || '', label: label, placeholder: ph, autocomplete: ac, disabled: !!el.disabled };
    var secret = type === 'password' || [name, el.id, label, ph, ac].some(function (v) { return v && SENS.test(String(v)); });
    if (secret && (tag === 'input' || tag === 'textarea')) el.setAttribute('data-tai-secret', '1');
    var parts = ['[' + n + ']', kind];
    if (kind === 'input') parts.push('type=' + type);
    if (label && kind !== 'input') parts.push('"' + label + '"');
    else if (label) parts.push('"' + label + '"');
    if (name) parts.push('name=' + clean(name, 40));
    if (ph && ph !== label) parts.push('placeholder="' + clean(ph, 40) + '"');
    if (tag === 'a') { var href = el.getAttribute('href') || ''; if (href) { m.href = href; parts.push('href=' + clean(href, 100)); } }
    if (/^(checkbox|radio)$/.test(type) || role === 'checkbox' || role === 'switch') { var on = el.checked || el.getAttribute('aria-checked') === 'true'; parts.push(on ? 'checked' : 'unchecked'); }
    else if (tag === 'select') { var so = el.options && el.options[el.selectedIndex]; if (so) parts.push('value="' + clean(so.text, 40) + '"'); }
    else if ((tag === 'input' || tag === 'textarea') && !secret && type !== 'file' && el.value) parts.push('value="' + clean(el.value, 60) + '"');
    if (el.disabled) parts.push('disabled');
    if (secret && (tag === 'input' || tag === 'textarea')) parts.push('(private field: the person types it)');
    m.sensitive = secret;
    elements.push(parts.join(' '));
    meta[n] = m;
  }
  var text = (doc.body && (doc.body.innerText || doc.body.textContent)) || '';
  var hosts = deepAll(doc, '*').filter(function (e) { return e.shadowRoot; });   // words inside shadow roots are not in innerText
  for (var q = 0; q < hosts.length && text.length < MAXTEXT * 2; q++) {
    var kids = hosts[q].shadowRoot.children;
    for (var z = 0; z < kids.length; z++) { var kk = kids[z]; if (/^(STYLE|SCRIPT|TEMPLATE|SLOT)$/.test(kk.tagName)) continue; var tx = kk.innerText != null ? kk.innerText : kk.textContent; if (tx && tx.trim()) text += '\n' + tx; }
  }
  text = text.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, MAXTEXT);
  var se = doc.scrollingElement || doc.documentElement;
  return { url: location.href, title: doc.title || '', text: text, elements: elements, meta: meta, scrollY: se ? se.scrollTop : 0, viewH: window.innerHeight, docH: se ? se.scrollHeight : 0 };
}
module.exports = { extractPageState };
