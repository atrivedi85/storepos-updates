// Hotel Desk: Ask Hotel Desk cards (cloud/src/hotel-actmore.js). Loaded before assistant.js. Draws one card or several in order, runs the
// ordinary operation when the person presses the card's button, opens the window or report a card names, and remembers what a follow-up
// ("undo", "same for 116", "no, 115") is about. Nothing runs without that press.
'use strict';
const amCards = j => j.card ? [j.card] : j.cards || [];
const amState = (it, i) => { if (it.a.card) return it; it.st = it.st || []; return it.st[i] || (it.st[i] = {}); };
function amDraw(it) {
  const at = ASK.items.indexOf(it);
  return amCards(it.a).map((k, i) => { const s = amState(it, i);
    return `<div class="ascard${s.done ? ' done' : ''}">${it.a.cards && it.a.cards.length > 1 ? `<div class="hint">${i + 1} of ${it.a.cards.length}</div>` : ''}<b>${esc(k.title)}</b><ul>${k.lines.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${(k.warnings || []).map(x => `<div class="ainote">${esc(x)}</div>`).join('')}`
      + (s.done ? `<div class="asok">✔ Done.</div>` + (s.note ? `<div class="ainote">${esc(s.note)}</div>` : '') + (s.undo ? `<button type="button" class="btn sm" data-as="undo" data-i="${at}" data-c="${i}">Undo</button> ` : s.undone ? '<div class="hint">Undone: it is as it was before.</div>' : '') + (s.err ? `<div class="err">${esc(s.err)}</div>` : '') : s.no ? `<div class="hint">Cancelled. Nothing was changed.</div>` : s.old ? `<div class="hint">${s.err ? esc(s.err) : 'Changed below. Nothing was done from this card.'}</div>` : s.err ? `<div class="err">${esc(s.err)}</div>` : '')
      + `<div class="ascardb">${s.done || s.no || s.old ? '' : `<button type="button" class="btn sm green" data-as="do" data-i="${at}" data-c="${i}" ${k.blocked || s.busy ? 'disabled' : ''}>${esc(k.label)}</button> <button type="button" class="btn sm" data-as="nodo" data-i="${at}" data-c="${i}">Cancel</button> `}${k.resId ? `<button type="button" class="btn sm" data-as="res" data-id="${k.resId}">Open the reservation</button>` : ''}</div></div>`; }).join('');
}
// what the next sentence may be about: the newest card, and whether its button was pressed
function amPrev() {
  for (let i = ASK.items.length - 1; i >= 0 && i >= ASK.items.length - 4; i--) { const it = ASK.items[i]; if (!it.a) continue; const l = amCards(it.a); if (!l.length) continue;
    const n = l.length - 1, k = l[n], s = amState(it, n); return k.again && !s.no ? { again: k.again, done: !!s.done } : null; }
  return null;
}
// a corrected card takes the place of the one not pressed yet
function amReplace(it) {
  if (!it.a || !it.a.card || !it.a.card.replaces) return;
  for (let i = ASK.items.indexOf(it) - 1; i >= 0; i--) { const o = ASK.items[i]; if (!o.a || !amCards(o.a).length) continue; const n = amCards(o.a).length - 1, s = amState(o, n); if (!s.done) s.old = true; return; }
}
// one operation, with the same two questions the screens ask (dirty room, Do Not Rent) and the manager's "check out with a balance"
async function amOp(name, a) {
  const more = {};
  for (;;) {
    try { return await op(name, { ...a, ...more }); } catch (e) {
      if (e.status === 412 && name === 'checkOut' && !more.force && boss() && confirm(e.message + '\n\nCheck out anyway and leave the balance on the folio?')) more.force = true;
      else if (e.status === 412 && name !== 'checkOut' && !more.dirtyOk && confirm(e.message)) more.dirtyOk = true;
      else if (e.status === 428 && !more.dnrOk && await dnrAlert(e.message)) more.dnrOk = true;
      else throw e;
    }
  }
}
// the window a card opens: the person finishes there (money is counted and cards are taken by a person)
async function amOpen(o) {
  if (o.w === 'print') { const f = await api('/folio?id=' + o.id);
    if (o.what === 'folio') { op('folioPrint', { id: f.res.id }).catch(() => {}); $('#print').innerHTML = folioPrintHtml(f); await pfWaitImages(); return window.print(); }
    return o.what === 'reg' ? xPrintReg(f.res) : printConf(f.res); }
  asClose();
  if (o.w === 'report') { view.name = 'reports'; view.rep = o.rep; view.repLabel = ''; view.repStage = 'result'; view.opt = {}; repDefaults(); if (o.from) { view.from = o.from; view.to = o.to || o.from; } return render(); }
  if (o.w === 'nightAudit') return nightAudit();
  if (o.w === 'shift') return shiftBox();
  if (o.w === 'folio') return openFolio(o.id);
  if (o.w === 'payWindow') { await openFolio(o.id); return postOpen('payment'); }
  view.name = o.w === 'messages' ? 'gmsg' : o.w === 'setup' ? 'setup' : 'home'; if (o.w === 'setup' && o.page) view.page = o.page; return render();
}
function amPress(it, i, yes) {
  const k = amCards(it.a)[i]; if (!k) return; const s = amState(it, i); if (s.busy || s.done || s.no || s.old) return;
  if (!yes) { if (it.a.card) { it.a.card = null; it.a.summary = 'Cancelled. Nothing was changed.'; } else s.no = true; return asDraw(); }
  // several cards are pressed in order, so that the second never runs before the first
  for (let n = 0; n < i; n++) { const p = amState(it, n); if (!p.done && !p.no) { toast('Press the cards in order: ' + (n + 1) + ' first (or cancel it).'); return; } }
  s.busy = true; s.err = ''; asDraw();
  return (async () => {
    try {
      if (k.open) { await amOpen(k.open); s.done = true; }
      else { const list = k.ops || [[k.op, k.args]]; for (let n = s.at || 0; n < list.length; n++) { const seen = (k.seen || [])[n], a = list[n][1], r = await amOp(list[n][0], seen ? { ...a, chatSeen: seen } : a); s.at = n + 1; if (r && r.undo) s.undo = r.undo;
        if (r && r.room && a.room && r.room !== a.room) s.note = 'Room ' + r.room + ' was used instead of room ' + a.room + '.'; } s.done = true; if (typeof refresh === 'function') await refresh(); }
    } catch (e) {
      s.err = e.cancelled ? '' : e.message;
      // something on the card is no longer true: show a new card made from what is there now; this one can no longer be pressed
      if (e.data && e.data.stale && k.again) { try { const a = await api('/help/act', { redo: k.again }); s.old = true; a.summary = e.message + (a.card || a.cards ? ' Here is a new card.' : ' ' + (a.summary || '')); if (a.card && a.card.title === a.summary) a.card.title = k.title; ASK.items.push({ a }); if (typeof refresh === 'function') await refresh(); } catch (x) { s.err = e.message + ' Say it again.'; } }
    }
    s.busy = false; if (asBox()) asDraw();
  })();
}
// Undo on an online-selling card (hotel-otachat.js): the server puts back only what is still as that card left it
async function amUndo(it, i) {
  const s = amState(it, i); if (!s.undo || s.busy) return; s.busy = true; s.err = '';
  try { await op('otaChat', { act: 'undo', id: s.undo }); s.undo = ''; s.undone = true; if (typeof refresh === 'function') await refresh(); } catch (e) { s.err = e.message; }
  s.busy = false; asDraw();
}
