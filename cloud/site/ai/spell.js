/* TrivediAI spelling help (Dec 20 2026): a "Did you mean" line above the chat box and "fix spelling as I type".
   Works in browsers and in the Windows desktop app (it is the same page). The English word list and the small
   spell checker (nspell) are loaded only when the page is idle or at the first key, never at page start.
   Rules: never touch names, ALL CAPS, words with numbers, web addresses, e-mails, file names, `code`, pasted text or the owner's own words.
   Used by app.js:  TaiSpell.mount({ q, form, fine, langOk })  and  TaiSpell.beforeSend(). */
(function () {
  'use strict';
  var KEY_ON = 'tai.spell.on', KEY_KEEP = 'tai.spell.keep';
  var script = document.currentScript, SRC = script && script.src ? script.src : '';
  var VER = (SRC.match(/[?&]v=([\w.-]+)/) || [])[1] || '';
  var BASE = SRC ? new URL('vendor/', SRC).href : 'vendor/';

  // words that are never flagged (the owner's own words, short chat words, a few Hindi / Gujarati words typed in English letters)
  var OWN = ('trivediai trivedi trivedipos unifi ubiquiti protect ollama qwen pdfstudio draftstudio evansville onelife econolodge ledgerdesk ledger phonevault flyfast roku hindi gujarati ' +
    'wifi ok okay lol pls plz thx thanx tho gonna wanna gotta yeah yep yup nope hmm hm umm btw fyi asap etc vs app apps email emails online website websites login logins signin signup username ' +
    'config repo github nvidia deepseek chatgpt claude anthropic android iphone ipad macbook webhook api llm pms pos ota ssid vpn dns html css json javascript nodejs npm ' +
    'kem cho chho majama chhe nathi hoon aap kaise kya hai nahi nahin theek thik bhai kaam karo bolo aaj kal abhi mujhe tum hum kuch bahut accha acha namaste dhanyavad shukriya ' +
    'wi-fi desk').split(/\s+/);
  var OWNSET = Object.create(null); OWN.forEach(function (w) { if (w) OWNSET[w] = 1; });
  // typos so common that we fix them even at 3 letters
  var SHORT = { teh: 'the', adn: 'and', waht: 'what', hte: 'the', taht: 'that', thier: 'their', jsut: 'just', yuo: 'you', nto: 'not', fro: 'for' };

  var spell = null, loading = null, tries = 0, keep = Object.create(null), sessionKeep = Object.create(null), on = true;
  try { JSON.parse(localStorage.getItem(KEY_KEEP) || '[]').forEach(function (w) { if (typeof w === 'string') keep[w] = 1; }); } catch (e) { /* none */ }
  try { on = localStorage.getItem(KEY_ON) !== '0'; } catch (e) { /* none */ }
  function saveKeep() { try { localStorage.setItem(KEY_KEEP, JSON.stringify(Object.keys(keep).slice(-500))); } catch (e) { /* none */ } }

  // ---------- loading (lazy) ----------
  function loadScript(url) {
    return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = url; s.async = true; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  }
  function text(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error('no ' + url); return r.text(); }); }
  function load() {
    if (spell) return Promise.resolve(spell);
    if (loading) return loading;
    if (tries >= 2) return Promise.resolve(null);
    tries++;
    var q = VER ? '?v=' + VER : '';
    loading = Promise.all([window.NSpell ? 0 : loadScript(BASE + 'nspell.min.js' + q), text(BASE + 'en.aff' + q), text(BASE + 'en.dic' + q)]).then(function (r) {
      return new Promise(function (ok) { (window.requestIdleCallback || function (f) { return setTimeout(f, 30); })(function () { spell = window.NSpell(r[1], r[2]); ok(spell); }); });
    }).catch(function () { loading = null; return null; });
    return loading;
  }

  // ---------- reading the text ----------
  function oneEdit(a, b) {   // how b differs from a by ONE change: 'ins' 'del' 'sub' 'swap', or '' when it is more than one change
    if (a === b) return '';
    var la = a.length, lb = b.length, i = 0;
    if (Math.abs(la - lb) > 1) return '';
    while (i < la && i < lb && a[i] === b[i]) i++;
    if (la === lb) {
      if (a.slice(i + 1) === b.slice(i + 1)) return 'sub';
      if (i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) return 'swap';
      return '';
    }
    if (la < lb) return a.slice(i) === b.slice(i + 1) ? 'ins' : '';
    return a.slice(i + 1) === b.slice(i) ? 'del' : '';
  }
  var LEAD = /^[("'\u201c\u2018\[{<*_`\-]+/, TRAIL = /[)"'\u201d\u2019\]}>.,!?;:*_`\u2026\-]+$/;
  function sentenceStart(text, at) { return /(^|[.!?]|\n)\s*$/.test(text.slice(0, at).replace(/["'\u201c\u2018(\[*_`]+$/, '')); }
  // is the word [s,e) of text a spelling mistake? Returns { word, start, end } or null.
  function judge(text, s, e) {
    var raw = text.slice(s, e), w = raw.replace(/\u2019/g, "'");
    if (w.length < 3 || /[^A-Za-z']/.test(w)) return null;                 // numbers, addresses, e-mails, file names, other alphabets
    if (/^'|'$/.test(w)) return null;
    if (w === w.toUpperCase()) return null;                                  // ALL CAPS (short names, codes)
    if (/[A-Z]/.test(w.slice(1))) return null;                               // iPhone, UniFi, camelCase
    if (/^[A-Z]/.test(w) && !sentenceStart(text, s)) return null;            // a name
    if ((text.slice(0, s).match(/`/g) || []).length % 2) return null;        // inside `code`
    var lw = w.toLowerCase();
    if (OWNSET[lw] || keep[lw] || sessionKeep[lw]) return null;
    if (spell.correct(w) || spell.correct(lw)) return null;
    return { word: w, start: s, end: e };
  }
  function tokens(text) {   // every word (without the commas and quotes round it) with its place in the text
    var out = [], re = /\S+/g, m;
    while ((m = re.exec(text))) {
      var t = m[0], a = (t.match(LEAD) || [''])[0].length, b = t.length - (t.slice(a).match(TRAIL) || [''])[0].length;
      if (/\//.test(t) || /@/.test(t) || /:\/\//.test(t) || /\\/.test(t)) continue;   // addresses and paths
      if (b > a) out.push([m.index + a, m.index + b]);
    }
    return out;
  }
  function lastWrong(text) {
    var tk = tokens(text);
    for (var i = tk.length - 1; i >= 0; i--) { var j = judge(text, tk[i][0], tk[i][1]); if (j) return j; }
    return null;
  }
  function matchCase(orig, w) { return /^[A-Z]/.test(orig) ? w.charAt(0).toUpperCase() + w.slice(1) : w; }
  function suggestions(orig) {
    var lw = orig.toLowerCase(), list = [], seen = Object.create(null);
    function add(x) { var k = x.toLowerCase(); if (!/^[A-Za-z']+$/.test(x) || seen[k] || k === lw) return; seen[k] = 1; list.push(matchCase(orig, /^[A-Z]/.test(orig) ? k : x)); }
    if (SHORT[lw]) add(SHORT[lw]);
    spell.suggest(orig).forEach(function (x) { if (/^[A-Z]/.test(orig) || !/[A-Z]/.test(x)) add(x); });
    return list.slice(0, 3);
  }
  // the one fix we are sure about, or ''
  function sureFix(orig) {
    var lw = orig.toLowerCase();
    if (SHORT[lw]) return matchCase(orig, SHORT[lw]);
    if (lw.length < 4) return '';
    var s = suggestions(orig); if (!s.length) return '';
    var best = s[0].toLowerCase(), how = oneEdit(lw, best);
    if (!how || best[0] !== lw[0] || best[best.length - 1] !== lw[lw.length - 1]) return '';
    var others = spell.suggest(orig).filter(function (x) { var k = x.toLowerCase(); return k !== best && oneEdit(lw, k); });
    if (others.length && how !== 'swap') return '';                              // two possible fixes: ask, do not guess
    return s[0];
  }

  // ---------- the page part ----------
  function mount(o) {
    var q = o.q, form = o.form, langOk = o.langOk || function () { return true; };
    var holder = document.createElement('div'); holder.className = 'spell'; holder.setAttribute('role', 'status'); holder.setAttribute('aria-live', 'polite'); holder.setAttribute('aria-atomic', 'true');
    form.insertBefore(holder, form.firstChild);
    if (o.fine && !document.getElementById('spellOn')) {
      var lab = document.createElement('label'); lab.className = 'spsw'; lab.title = 'Spelling suggestions still show above the box when this is off';
      lab.innerHTML = '<input type="checkbox" role="switch" id="spellOn"><span class="swk" aria-hidden="true"></span><span>Fix spelling as I type</span>';
      o.fine.insertAdjacentElement('afterend', lab);
      var cb = lab.querySelector('input'); cb.checked = on;
      cb.addEventListener('change', function () { on = cb.checked; try { localStorage.setItem(KEY_ON, on ? '1' : '0'); } catch (e) { /* none */ } lastFix = null; });
    }
    var lastFix = null, notice = null, noticeTimer = 0, timer = 0, dismissed = null, internal = false, prev = q.value, sel = [0, 0], paste = null, shown = null;

    function active() { return !!spell && langOk(); }
    function clearNotice() { clearTimeout(noticeTimer); notice = null; }
    function draw(node) { holder.textContent = ''; if (node) holder.appendChild(node); }
    function btn(cls, label, txt, fn) {
      var b = document.createElement('button'); b.type = 'button'; b.className = cls; b.setAttribute('aria-label', label); b.textContent = txt;
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });   // the cursor stays in the chat box
      b.addEventListener('click', function (e) { e.preventDefault(); fn(); q.focus(); });
      return b;
    }
    function row() { var d = document.createElement('div'); d.className = 'spin'; return d; }
    function sp(txt, cls) { var s = document.createElement('span'); if (cls) s.className = cls; s.textContent = txt; return s; }
    function sep() { var s = sp('\u00b7', 'spdot'); s.setAttribute('aria-hidden', 'true'); return s; }

    function setValue(v, caret) {   // a change made by this file: let the page grow the box, but do not count it as typing
      internal = true; q.value = v; try { q.setSelectionRange(caret, caret); } catch (e) { /* none */ }
      try { q.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { /* none */ }
      internal = false; prev = q.value;
    }
    function replaceWord(w, repl) {
      var v = q.value; if (v.slice(w.start, w.end).replace(/\u2019/g, "'") !== w.word) return false;
      setValue(v.slice(0, w.start) + repl + v.slice(w.end), w.start + repl.length); lastFix = null; clearNotice(); refresh(); return true;
    }
    function showWrong(j) {
      shown = j; var sg = suggestions(j.word), d = row();
      d.appendChild(sp(j.word, 'spw')); var ar = sp('\u2192', 'sparr'); ar.setAttribute('aria-hidden', 'true'); d.appendChild(ar);
      if (!sg.length) d.appendChild(sp('no suggestion', 'spno'));
      sg.forEach(function (x, i) { if (i) d.appendChild(sep()); d.appendChild(btn('spsg', 'Change ' + j.word + ' to ' + x, x, function () { replaceWord(j, x); })); });
      d.appendChild(btn('spkeep', 'Keep the spelling ' + j.word + ' and stop asking', '\u00d7 Keep', function () {
        var k = j.word.toLowerCase(); keep[k] = 1; saveKeep(); refresh();
      }));
      draw(d);
    }
    function showNotice() {
      var d = row(); d.appendChild(sp('Changed \u201c' + notice.orig + '\u201d to \u201c' + notice.fixed + '\u201d'));
      if (lastFix && q.value === lastFix.value) { d.appendChild(sep()); d.appendChild(btn('spsg', 'Undo: put ' + notice.orig + ' back', 'Undo', function () { undo(); })); }
      draw(d);
    }
    function refresh() {
      clearTimeout(timer); shown = null;
      var j = active() && q.value !== dismissed ? lastWrong(q.value) : null;
      if (j) { clearNotice(); showWrong(j); return; }
      if (notice && active()) { showNotice(); return; }
      draw(null);
    }
    function later() { clearTimeout(timer); timer = setTimeout(refresh, 350); }
    function undo() {
      var f = lastFix; if (!f || q.value !== f.value) return false;
      sessionKeep[f.orig.toLowerCase()] = 1;
      setValue(f.value.slice(0, f.start) + f.orig + f.value.slice(f.start + f.fixed.length), f.caret + f.orig.length - f.fixed.length);
      lastFix = null; clearNotice(); refresh(); return true;
    }
    function allowed() { return on && active(); }
    function inPaste(s, e) { return !!paste && s < paste[1] && e > paste[0]; }

    function onInput(e) {
      if (internal) return;
      var v = q.value, caret = q.selectionStart, delta = v.length - prev.length;
      if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop' || e.inputType === 'insertFromPasteAsQuotation') { paste = [Math.max(0, Math.min(sel[0], caret)), caret]; if (delta > 0 && caret - delta < paste[0]) paste[0] = caret - delta; }
      else if (paste) { var at = caret - delta; if (!v) paste = null; else if (at <= paste[0]) paste = [paste[0] + delta, paste[1] + delta]; else if (at < paste[1]) paste[1] += delta; }
      prev = v; lastFix = null; dismissed = null;
      if (!v) { clearNotice(); }
      if (e.inputType === 'insertText' && e.data && e.data.length === 1 && /[ .,!?;:]/.test(e.data) && allowed() && !e.isComposing && q.selectionEnd === caret && v.charAt(caret - 1) === e.data) autoFix(v, caret - 1, caret);
      later();
    }
    // the word that ends right before the key just pressed
    function autoFix(v, delim, caret) {
      if (/[A-Za-z0-9'\u2019]/.test(v.charAt(caret))) return;                     // the cursor is in the middle of a word
      var ts = delim; while (ts > 0 && !/\s/.test(v.charAt(ts - 1))) ts--;
      var tk = tokens(v.slice(ts, delim)); if (!tk.length) return;
      var t = tk[tk.length - 1], s = ts + t[0], en = ts + t[1];
      var j = judge(v, s, en); if (!j || inPaste(s, en)) return;
      var fix = sureFix(j.word); if (!fix) return;
      var nv = v.slice(0, s) + fix + v.slice(en), nc = caret + fix.length - (en - s);
      setValue(nv, nc);
      lastFix = { orig: j.word, fixed: fix, start: s, caret: nc, value: nv };
      clearNotice(); notice = { orig: j.word, fixed: fix };
      noticeTimer = setTimeout(function () { notice = null; refresh(); }, 3000);
      refresh();
    }
    // Enter / Send: fix the last word first
    function beforeSend() {
      if (!allowed()) return;
      var v = q.value, end = v.replace(/\s+$/, '').length; if (!end || q.selectionStart < end) return;
      var tk = tokens(v.slice(0, end)); if (!tk.length) return;
      var t = tk[tk.length - 1]; if (end - t[1] > 3) return;
      var j = judge(v, t[0], t[1]); if (!j || inPaste(t[0], t[1])) return;
      var fix = sureFix(j.word); if (!fix) return;
      internal = true; q.value = v.slice(0, t[0]) + fix + v.slice(t[1]); internal = false; prev = q.value; lastFix = null; clearNotice(); draw(null);
    }
    q.addEventListener('beforeinput', function () { sel = [q.selectionStart, q.selectionEnd]; });
    q.addEventListener('input', onInput);
    q.addEventListener('keydown', function (e) {
      if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && lastFix && q.selectionStart === q.selectionEnd && q.selectionStart === lastFix.caret && q.value === lastFix.value) { e.preventDefault(); undo(); return; }
      if (e.key === 'Escape' && holder.firstChild) { dismissed = q.value; clearNotice(); draw(null); }
    });
    q.addEventListener('focus', function () { load().then(refresh); });
    q.addEventListener('keydown', function first() { q.removeEventListener('keydown', first); load().then(refresh); });
    form.addEventListener('change', function (e) { if (e.target && e.target.id === 'micLang') { lastFix = null; clearNotice(); refresh(); } });
    (window.requestIdleCallback || function (f) { return setTimeout(f, 3000); })(function () { load(); }, { timeout: 6000 });
    api.beforeSend = beforeSend; api.refresh = refresh;
  }
  var api = { mount: mount, beforeSend: function () { /* until mounted */ }, refresh: function () { /* until mounted */ }, _load: load, _oneEdit: oneEdit };
  window.TaiSpell = api;
})();
