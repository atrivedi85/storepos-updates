/* "✨ Ask": the button and panel both FlyFast and the Back Office use. Server: cloud/src/ask-kit.js, flyfast-ask.js, office-ask.js.
   The server answers with plain data; this only draws it. Nothing is saved until "Yes" on a card, and Yes posts to the same route the
   screen's own button uses. Everything shown goes in as text, never as HTML. */
(function () {
  'use strict';
  var cfg = null, btn = null, panel = null, rec = null, busy = false, turn = 0;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function button(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.onclick = fn; return b; }
  var q = function (s) { return panel.querySelector(s); };

  function mount(o) {
    unmount(); cfg = o;
    btn = button('ask-open', '✨ Ask', open); btn.id = 'askBtn';
    panel = el('div', 'ask-panel'); panel.id = 'askPanel'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', cfg.title);
    var head = el('div', 'ask-head'); head.appendChild(el('strong', '', '✨ ' + cfg.title)); var x = button('ask-x', '✕', close); x.setAttribute('aria-label', 'Close'); head.appendChild(x);
    var out = el('div', 'ask-out'); out.id = 'askOut'; out.setAttribute('aria-live', 'polite');
    var form = el('form', 'ask-form');
    var box = el('textarea'); box.id = 'askText'; box.rows = 2; box.maxLength = 300; box.placeholder = 'Type what you want…'; box.setAttribute('aria-label', 'Your question');
    var mic = button('ask-mic', '🎤', speak); mic.id = 'askMic'; mic.hidden = true; mic.setAttribute('aria-label', 'Speak');
    var go = el('button', 'ask-go', 'Ask'); go.id = 'askGo'; go.type = 'submit';
    form.appendChild(box); form.appendChild(mic); form.appendChild(go);
    form.onsubmit = function (e) { e.preventDefault(); send(box.value); };
    box.onkeydown = function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(box.value); } };
    panel.onkeydown = function (e) { if (e.key === 'Escape') close(); e.stopPropagation(); };   // the screen's own keys (F7, Alt+S) stay out of the panel
    panel.appendChild(head); panel.appendChild(out); panel.appendChild(form);
    document.body.appendChild(btn); document.body.appendChild(panel);
    examples();
  }
  function unmount() { stopMic(); if (btn) btn.remove(); if (panel) panel.remove(); btn = panel = null; busy = false; turn++; }
  function open() { panel.hidden = false; btn.hidden = true; q('#askText').focus(); micCheck(); }
  function close() { stopMic(); panel.hidden = true; btn.hidden = false; btn.focus(); }
  function examples() {
    var out = q('#askOut'); out.textContent = ''; out.appendChild(el('p', 'ask-soft', 'Try one of these:'));
    cfg.examples.forEach(function (t) { out.appendChild(button('ask-ex', t, function () { q('#askText').value = t; send(t); })); });
  }
  function say(text, cls) { var out = q('#askOut'); out.textContent = ''; out.appendChild(el('p', cls || 'ask-soft', text)); }

  function send(text) {
    text = String(text || '').trim(); if (!text || busy) return;
    busy = true; var mine = ++turn; q('#askGo').disabled = true; say('Thinking…');
    var body = { text: text }, extra = cfg.extra ? cfg.extra() : {}; Object.keys(extra).forEach(function (k) { body[k] = extra[k]; });
    cfg.api('POST', 'ask', body).then(function (r) { if (mine === turn) show(r); }, function (e) { if (mine === turn) say(e.message, 'ask-bad'); })
      .then(function () { if (mine === turn) { busy = false; q('#askGo').disabled = false; } });
  }

  function pairs(rows) { var d = el('dl', 'ask-rows'); rows.forEach(function (r) { var line = el('div'); line.appendChild(el('dt', '', r[0])); line.appendChild(el('dd', '', r[1])); d.appendChild(line); }); return d; }
  function link(href, text) { var a = el('a', 'ask-link', text); a.href = href; a.onclick = function () { close(); }; return a; }
  function table(t) {
    var wrap = el('div', 'ask-tbl'), tb = el('table'), right = t.right || [];
    function row(cells, tag) { var tr = el('tr'); cells.forEach(function (c, i) { var td = el(tag, right.indexOf(i) >= 0 ? 'n' : ''); if (c && typeof c === 'object') td.appendChild(link(c.href, c.t)); else td.textContent = c; tr.appendChild(td); }); return tr; }
    var h = el('thead'); h.appendChild(row(t.head, 'th')); tb.appendChild(h);
    var b = el('tbody'); t.rows.forEach(function (r) { b.appendChild(row(r, 'td')); }); tb.appendChild(b);
    if (t.foot) { var f = el('tfoot'); f.appendChild(row(t.foot, 'td')); tb.appendChild(f); }
    wrap.appendChild(tb); return wrap;
  }
  function notes(to, list) { (list || []).forEach(function (n) { to.appendChild(el('p', 'ask-note', n)); }); }

  function show(r) {
    var out = q('#askOut'); out.textContent = '';
    if (r.open) { close(); q('#askText').value = ''; say('The booking form is filled. Check it and press Save.'); r.open.fill.notes = r.notes || []; cfg.fill(r.open); return; }
    if (r.card) { out.appendChild(card(r.card)); return; }
    if (r.title) out.appendChild(el('h3', '', r.title));
    if (r.note) out.appendChild(el('p', 'ask-soft', r.note));
    if (r.rows) out.appendChild(pairs(r.rows));
    notes(out, r.notes);
    if (r.table) { out.appendChild(table(r.table)); if (r.table.more) out.appendChild(el('p', 'ask-soft', 'and ' + r.table.more + ' more. Open the screen to see all.')); }
    if (r.link) out.appendChild(link(r.link.href, r.link.text + ' →'));
    (r.choices || []).forEach(function (c) { out.appendChild(button('ask-ex', c.label, function () { out.textContent = ''; out.appendChild(card(c.card)); })); });
  }

  function card(c) {
    var box = el('div', 'ask-card'), msg = el('p', 'ask-msg'), acts = el('div', 'ask-acts');
    msg.setAttribute('role', 'status');
    box.appendChild(el('h3', '', c.title)); box.appendChild(pairs(c.rows)); notes(box, c.notes); box.appendChild(msg); box.appendChild(acts);
    var yes = button('ask-yes', c.yes, function () {
      if (yes.disabled) return;
      yes.disabled = no.disabled = true; msg.className = 'ask-msg'; msg.textContent = 'Saving…';
      cfg.api('POST', c.post.path, c.post.body).then(function (res) {
        msg.className = 'ask-msg ask-ok'; msg.textContent = '✓ ' + c.done; acts.textContent = ''; box.classList.add('saved');
        if (c.undo && res.id) acts.appendChild(undo(c.undo, res.id, msg));
        q('#askText').value = ''; cfg.saved();
      }, function (e) { msg.className = 'ask-msg ask-bad'; msg.textContent = e.message; yes.disabled = no.disabled = false; });   // the same card again: the same mark, so it can never save twice
    });
    var no = button('ask-no', 'No', function () { examples(); q('#askOut').insertBefore(el('p', 'ask-soft', 'Nothing was saved.'), q('#askOut').firstChild); });
    acts.appendChild(yes); acts.appendChild(no);
    return box;
  }
  function undo(u, id, msg) {
    var b = button('ask-no', 'Undo', function () {
      b.disabled = true;
      var body = { id: id }; Object.keys(u.body).forEach(function (k) { body[k] = u.body[k]; });
      cfg.api('POST', u.path, body).then(function () { msg.textContent = u.done; b.remove(); cfg.saved(); }, function (e) { msg.className = 'ask-msg ask-bad'; msg.textContent = e.message; b.disabled = false; });
    });
    return b;
  }

  /* speaking: the button is there only when this device has a microphone AND the speech reader is on */
  function micCheck() {
    var mic = q('#askMic'), p = panel, md = navigator.mediaDevices;
    if (!window.PCSpeech || !window.MediaRecorder || !md || !md.getUserMedia || !md.enumerateDevices) { mic.hidden = true; return; }
    md.enumerateDevices().then(function (list) {
      if (!list.some(function (d) { return d.kind === 'audioinput'; })) return false;
      return cfg.api('GET', 'ask/voice').then(function (r) { return !!r.can; });
    }).then(function (can) { if (panel === p) mic.hidden = !can; }, function () { if (panel === p) mic.hidden = true; });
  }
  function stopMic() { if (rec) { rec.cancel(); rec = null; if (panel) { var m = q('#askMic'); m.textContent = '🎤'; m.classList.remove('on'); } } }
  function speak() {
    var mic = q('#askMic'), p = panel;
    if (rec) {
      var r = rec; rec = null; mic.textContent = '🎤'; mic.classList.remove('on'); say('Listening to what you said…');
      r.stop().then(function (a) { return cfg.api('POST', 'ask/voice', { audio: a.b64 }); }).then(function (j) {
        if (panel !== p) return;
        if (!j.text) { say('I could not hear any words. Try again or type.', 'ask-bad'); return; }
        q('#askText').value = j.text; send(j.text);
      }, function (e) { if (panel === p) say(e.message, 'ask-bad'); });
      return;
    }
    if (busy) return;
    PCSpeech.record({ onTick: function (s) { if (rec && s >= 60) speak(); } }).then(function (h) {
      if (panel !== p || p.hidden) { h.cancel(); return; }
      rec = h; mic.textContent = '⏹'; mic.classList.add('on'); say('Speak now, then press the red button.');
    }, function (e) { if (panel === p) say(e.message, 'ask-bad'); });
  }
  window.AskKit = { mount: mount, unmount: unmount };
})();
