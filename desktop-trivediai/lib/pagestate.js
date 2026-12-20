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
  // ---- tooltips (icons, 0.6.2): visible role=tooltip boxes, plus small floating boxes that were not there before the mouse moved (window.__taiFloat) ----
  function floatingNow() {
    var out = [], all = deepAll(doc, '*');
    for (var a = 0; a < all.length && out.length < 200; a++) {
      var e = all[a], cs = window.getComputedStyle(e);
      if ((cs.position === 'fixed' || cs.position === 'absolute') && visible(e)) out.push(e);
    }
    return out;
  }
  function tooltipText() {
    var found = [], seen = deepAll(doc, '[role=tooltip]');
    var base = window.__taiFloat, fl = base ? floatingNow() : [];
    for (var f = 0; f < fl.length; f++) {
      if (base.indexOf(fl[f]) >= 0) continue;
      var rr = fl[f].getBoundingClientRect(), tx0 = clean(fl[f].textContent, 120);
      if (tx0 && tx0.length <= 80 && (opts.noLayout || (rr.width < 400 && rr.height < 140)) && !fl[f].querySelector('input,textarea,select')) seen.push(fl[f]);
    }
    for (var t = 0; t < seen.length && found.length < 3; t++) {
      if (!visible(seen[t])) continue;
      var tx = clean(seen[t].textContent, 120);
      if (tx && tx.length <= 120 && found.indexOf(tx) < 0 && !SENS.test(tx)) found.push(tx);
    }
    return found.join(' | ');
  }
  if (opts.baseline) { window.__taiFloat = floatingNow(); return { baseline: true }; }
  if (opts.tooltipOnly) return { tooltip: tooltipText() };
  var old = deepAll(doc, '[data-tai]');
  for (var i = 0; i < old.length; i++) { old[i].removeAttribute('data-tai'); old[i].removeAttribute('data-tai-secret'); old[i].removeAttribute('data-tai-un'); }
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
  // ---- icon-only buttons (0.6.2): a hint for an item that has no words, from the page's own clues; never from values the person typed ----
  var TW = /^(flex|inline|block|grid|items|justify|text|bg|border|rounded|shadow|font|gap|w|h|p|m|px|py|pt|pb|pl|pr|mx|my|mt|mb|ml|mr|z|top|left|right|bottom|overflow|cursor|transition|opacity|fill|stroke|leading|tracking|self|content|place|sr|order|col|row|space|min|max|ring|outline|hover|focus|dark|group|peer|css|sc|jsx|svelte|ng|mat|ant|el|mui|v|js|is|has)$/i;
  var GEN = /^(btn|button|buttons|hidden|relative|absolute|fixed|container|wrapper|item|items|icon|icons|svg|img|link|nav|navbar|menu|menuitem|active|selected|current|disabled|open|show|shown|visible|clickable|pointer|root|base|small|large|medium|primary|secondary|default|ghost|tab|tabs|list|label|first|last|fa|fas|far|fab|ic|i|material|inner|outer|ripple|truncate|bold|uppercase|lowercase)$/i;
  function goodToken(t) {
    if (!/^[A-Za-z][A-Za-z0-9_-]{2,29}$/.test(t)) return false;
    var segs = t.split(/[-_]/);
    if (TW.test(segs[0])) return false;
    if (segs.every(function (g) { return GEN.test(g); })) return false;
    if (/[0-9]/.test(t)) return false;   // hashed or numbered styles (css-1x2y3z, col-6)
    if (/[bcdfghjklmnpqrstvwxz]{5,}/i.test(t)) return false;
    if (/[a-z][A-Z].*[a-z][A-Z]/.test(t) && !/^[a-z]+([A-Z][a-z]+)+$/.test(t)) return false;
    return true;
  }
  function tokensOf(node) {
    var c = node && node.getAttribute && node.getAttribute('class'); if (c && typeof c === 'object') c = c.baseVal;
    var out = [], parts = String(c || '').split(/\s+/);
    for (var q = 0; q < parts.length; q++) if (parts[q] && goodToken(parts[q])) out.push(parts[q].replace(/^(icon|icons|ic|fa|fas|far|fab|i)-/i, ''));
    return out;
  }
  function pathName(href) {
    try { var u = new URL(href, location.href); var seg = u.pathname.split('/').filter(Boolean); var last = seg[seg.length - 1] || ''; if (!last || /^[0-9a-f-]{16,}$/i.test(last) || /^\d+$/.test(last)) last = seg[seg.length - 2] || ''; return last; } catch (e) { return ''; }
  }
  function attrFrom(el, names) {
    var cand = [el], kids = el.querySelectorAll ? el.querySelectorAll('*') : [];
    for (var a = 0; a < kids.length && a < 12; a++) cand.push(kids[a]);
    if (el.parentElement) cand.push(el.parentElement);
    for (var c = 0; c < cand.length; c++) for (var b = 0; b < names.length; b++) { var v = cand[c].getAttribute && cand[c].getAttribute(names[b]); if (v && clean(v)) return clean(v, 40); }
    return '';
  }
  function iconHint(el, rn) {
    var h = '', i2;
    var st = el.querySelector && el.querySelector('svg > title, svg title'); if (st && clean(st.textContent)) h = clean(st.textContent, 40);
    if (!h && el.querySelector) { var sv = el.querySelector('svg[aria-label],[role=img][aria-label]'); if (sv) h = clean(sv.getAttribute('aria-label'), 40); }
    if (!h) h = attrFrom(el, ['data-testid', 'data-test-id', 'data-test', 'data-qa', 'data-cy']);
    if (!h) h = attrFrom(el, ['data-tooltip', 'data-tip', 'data-title', 'data-original-title', 'data-bs-original-title', 'data-tooltip-content', 'data-balloon']);
    if (!h && el.getAttribute('aria-describedby')) { var d = rn.querySelector('#' + String(el.getAttribute('aria-describedby').split(/\s+/)[0]).replace(/[^A-Za-z0-9_-]/g, '')); if (d) h = clean(d.textContent, 40); }
    if (!h && el.tagName.toLowerCase() !== 'a') { var la = (el.closest && el.closest('a[href]')) || (el.querySelector && el.querySelector('a[href]')); if (la) h = pathName(la.getAttribute('href')); }
    if (!h && el.id && goodToken(el.id)) h = el.id;
    if (!h) { var toks = tokensOf(el); var ds = el.querySelectorAll ? el.querySelectorAll('svg,i,span,img') : []; for (i2 = 0; i2 < ds.length && i2 < 6 && toks.length < 2; i2++) toks = toks.concat(tokensOf(ds[i2])); if (toks.length) h = toks.slice(0, 2).join(' '); }
    if (!h && el.querySelector) { var us = el.querySelector('use'); var uh = us && (us.getAttribute('href') || us.getAttribute('xlink:href')); if (uh && uh.indexOf('#') >= 0) h = uh.split('#').pop().replace(/^(icon|icons|ic)[-_]/i, ''); }
    if (!h && el.querySelector) { var im = el.querySelector('img[src]'); if (im) { var fn = String(im.getAttribute('src')).split('?')[0].split('/').pop().replace(/\.[A-Za-z0-9]+$/, ''); if (goodToken(fn.replace(/[._]/g, '-'))) h = fn; } }
    h = clean(h, 40);
    return h && !SENS.test(h) ? h : '';
  }
  function isCurrent(el) {
    var ac = el.getAttribute('aria-current'); if (ac && ac !== 'false') return true;
    var chain = [el, el.parentElement, el.parentElement && el.parentElement.parentElement];
    for (var c = 0; c < chain.length; c++) {
      var x = chain[c]; if (!x || !x.getAttribute) continue;
      if (x.getAttribute('aria-selected') === 'true' || x.getAttribute('aria-current') === 'page') return true;
      var cl = x.getAttribute('class'); if (cl && typeof cl === 'object') cl = cl.baseVal;
      if (cl && /(^|\s)([A-Za-z0-9]+[-_])?(active|selected|current)(\s|$|[-_])/i.test(String(cl)) && x !== doc.body) return true;
    }
    return false;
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
    if (label) parts.push('"' + label + '"');
    else if (tag !== 'input' && tag !== 'select' && tag !== 'textarea') {
      el.setAttribute('data-tai-un', '1');   // no words: the screenshot badge for it comes first
      var rn2 = el.getRootNode ? el.getRootNode() : doc; if (!rn2 || !rn2.querySelector) rn2 = doc;
      var hint = iconHint(el, rn2); if (hint) { m.hint = hint; parts.push('(icon: ' + hint + ')'); }
    }
    if (tag !== 'input' && tag !== 'select' && tag !== 'textarea' && isCurrent(el)) { m.current = true; parts.push('current'); }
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
  return { url: location.href, title: doc.title || '', text: text, elements: elements, meta: meta, tooltip: tooltipText(), scrollY: se ? se.scrollTop : 0, viewH: window.innerHeight, docH: se ? se.scrollHeight : 0 };
}
module.exports = { extractPageState };
