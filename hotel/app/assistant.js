// Hotel Desk: "Ask Hotel Desk" (the assistant). Loaded after app.js and aicheckin.js, so it shares S, api, run, esc, money, dshort, docHtml, openRes, view, render, repDefaults.
// A round button on every screen opens a small chat box. The question goes to the website, the owner's AI PC picks one read-only lookup, and the website answers from the hotel's own data.
// Questions show lists and tables. Orders ("check out 202") show a card; only the person's own Confirm runs the normal operation (op), with all of the hotel's rules. Every button uses data-as="..." (not data-act). The server side is cloud/src/hotel-assist.js and hotel-act.js.
'use strict';
const ASK = { items: [], busy: false };
const asOn = () => !!S && !!S.me && S.me.role !== 'hk' && S.me.role !== 'hks';
const asBox = () => $('#asBox');
const asClose = () => { const b = asBox(); if (b) b.remove(); };
const ASK_EXAMPLES = ['Check out 202', 'Reply to this review: The room was clean but the wifi was slow', 'Translate to Spanish: Checkout is at 11 AM', 'Add a $10 pet fee every night on 214', 'How do I give a refund?', 'How do I close my shift?', 'Who was in room 155 in December?', 'Who checked out yesterday?', 'How many rooms did we sell last week, and the revenue?', 'Guests with a balance', 'Customers who stayed from Dec 1 to Dec 15', 'Run the night audit report for Dec 1', 'Which rooms are dirty?', 'Revenue by room type last week'];

// the round button: shown on every screen after sign-in, hidden for housekeeping and on the login page
function asSync() {
  let b = $('#asFab'); const on = asOn();
  if (!b && on) { document.body.insertAdjacentHTML('beforeend', '<button type="button" id="asFab" class="asfab" data-as="open" aria-label="Ask Hotel Desk">💬<span>Ask Hotel Desk</span></button>'); b = $('#asFab'); }
  if (b) b.style.display = on ? '' : 'none';
}
setInterval(asSync, 1000); document.addEventListener('DOMContentLoaded', asSync);

function asOpen() {
  if (!S) return; if (asBox()) return;
  const ask = asOn(); HLP.keys = hlpWhere();   // help.js: every login gets the box; housekeeping gets Help only
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="asBox"><div class="mbox aibox asbox"><div class="mtitle thin">${ask ? 'Ask Hotel Desk · Help' : 'Help'}</div><div class="xbody"><div id="asLog" class="aslog"></div>
    <form id="asForm" class="asform"><input id="asQ" maxlength="2000" autocomplete="off" placeholder="${hlpPhone() ? 'Ask here' : ask ? 'Ask, or say what to do' : 'What are you trying to do?'}" aria-label="Your question">${ask ? '<input type="file" id="hlpFile" accept="image/*" hidden><button type="button" class="btn hlpcam" data-as="pick" aria-label="Show me a picture of where you are stuck" title="Show me a picture of where you are stuck">📷</button>' : ''}${typeof micBtn === 'function' ? micBtn('asQ', true) : ''}<button type="submit" class="btn blue" id="asGo">Ask</button></form>
    <p class="hint hlpfoot">${ask ? 'Ask a question, tell it what to do ("check out 202"), or show a picture of where you are stuck. Nothing changes until you press the green button. It never shows card numbers.' : 'Ask how to do something. The answers are written steps.'}</p>
    <div class="mfoot"><button type="button" class="btn" data-as="close">Close</button></div></div></div></div>`);
  asDraw(); hlpLoad().then(() => { if (!ASK.items.length) asDraw(); }).catch(() => {}); setTimeout(() => { const q = $('#asQ'); if (q) q.focus(); }, 50);
}
function asDraw() {
  const log = $('#asLog'); if (!log) return;
  const ex = asOn() ? `<p class="hint">Ask in plain words, for example:</p><div class="asex">${ASK_EXAMPLES.map(x => `<button type="button" class="asx" data-as="ex" data-q="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : '';
  log.innerHTML = ASK.items.map(asItem).join('') + (ASK.start || !ASK.items.length ? hlpStart() + (ASK.items.length ? '' : ex) : '');
  // a new answer is read from its question down, not from its end
  const last = [...log.querySelectorAll('.asa')].pop();
  log.scrollTop = !ASK.items.length ? 0 : ASK.start ? log.scrollHeight : last ? Math.max(0, last.offsetTop - log.offsetTop - 60) : log.scrollHeight;
}
const asStatus = s => ({ 'Checked out': 'g', 'In house': 'b', Reserved: 'a', Cancelled: 'r', 'No show': 'r' })[s] || 'a';
function asItem(it) {
  const q = it.q ? `<div class="asq">${esc(it.q)}</div>` : ''; if (it.wait) return q + `<div class="asa"><i>${esc(it.wait === true ? 'Looking it up… (this can take up to a minute)' : it.wait)}</i></div>`;
  const j = it.a || {}; if (j.ok === false) return q + `<div class="asa asbad">${esc(j.error || 'That did not work.')}</div>`;
  let h = `<div class="asa">`; if (j.asked && !j.help) h += `<div class="hint">${esc(j.asked)}</div>`; h += `<div class="assum${j.problem || j.understood === false ? ' asbad' : ''}">${esc(j.summary || '')}</div>`;
  if (j.stays && j.stays.length) h += `<div class="aslist">${j.stays.map(s => `<button type="button" class="asstay" data-as="res" data-id="${s.id}"><b>${esc(s.name)}</b> <span class="badge ${asStatus(s.status)}">${esc(s.status)}</span><br><span>${s.room ? 'Room ' + esc(s.room) + ' · ' : ''}${esc(dshort(s.arrive))} to ${esc(dshort(s.depart))} (${s.nights} ${s.nights === 1 ? 'night' : 'nights'})${s.company ? ' · ' + esc(s.company) : ''}${s.balance ? ' · owes ' + money(s.balance) : ''} · #${esc(s.conf)}${s.note ? ' · ' + esc(s.note) : ''}</span></button>`).join('')}</div>` + (j.total > j.stays.length ? `<div class="hint">Showing ${j.stays.length} of ${j.total}.</div>` : '');
  if (j.draft) h += `<textarea class="asdraft" rows="${Math.min(14, 3 + Math.ceil(j.draft.length / 70))}">${esc(j.draft)}</textarea><button type="button" class="btn sm blue" data-as="copy">📋 Copy</button>`;
  // An order (hotel-act.js): a card that says what will happen; the person's own Confirm runs the normal operation
  if (j.card) { const k = j.card, i = ASK.items.indexOf(it);
    h += `<div class="ascard${it.done ? ' done' : ''}"><b>${esc(k.title)}</b><ul>${k.lines.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${(k.warnings || []).map(x => `<div class="ainote">${esc(x)}</div>`).join('')}`
      + (it.done ? `<div class="asok">✔ Done.</div>` + (it.undo ? `<button type="button" class="btn sm" data-as="undo" data-i="${i}">Undo</button> ` : it.undone ? '<div class="hint">Undone: it is as it was before.</div>' : '') + (it.err ? `<div class="err">${esc(it.err)}</div>` : '') : it.err ? `<div class="err">${esc(it.err)}</div>` : '')
      + `<div class="ascardb">${it.done ? '' : `<button type="button" class="btn sm green" data-as="do" data-i="${i}" ${k.blocked || it.busy ? 'disabled' : ''}>${esc(k.label)}</button> <button type="button" class="btn sm" data-as="nodo" data-i="${i}">Cancel</button> `}${k.resId ? `<button type="button" class="btn sm" data-as="res" data-id="${k.resId}">Open the reservation</button>` : ''}</div></div>`; }
  if (j.choices && j.choices.length && it === ASK.items[ASK.items.length - 1]) h += `<div class="aschoice">${j.choices.map(c => `<button type="button" class="btn sm blue" data-as="ex" data-q="${esc(c.q)}">${esc(c.label)}</button>`).join(' ')}</div>`;
  if (j.pick) h += `<div class="aslist">${j.pick.map(p => `<button type="button" class="asstay" data-as="res" data-id="${p.id}"><b>${esc(p.name)}</b>${p.room ? ' · Room ' + esc(p.room) : ''}</button>`).join('')}</div>`;
  // "How do I ...?" (hotel-help.js): numbered steps, a tip, and a button that opens that screen
  if (j.help) { const hp = j.help; h += hlpOffer(hp);
    if (hp.go && !hp.aiText) h += `<button type="button" class="btn blue hlpgo" data-as="go" data-go="${esc(hp.go)}">Take me there ›</button>`;   // at the top, so a long answer on a phone still shows it
    h += (hp.note ? `<div class="ainote">${esc(hp.note)}</div>` : '') + hlpSteps(hp.steps) + (hp.tip ? `<div class="hint">💡 ${esc(hp.tip).replace(/&quot;(.+?)&quot;/g, '<b>$1</b>')}</div>` : '')
      + (hp.aiText ? `<button type="button" class="btn sm blue" data-as="aigo" data-t="${esc(hp.aiText)}">📷 Open AI Check-in with "${esc(hp.aiText.slice(0, 40))}"</button> ` : ''); }
  h += hlpExtra(j);
  if (j.doc && j.doc.blocks) h += `<div class="wrap asdoc">${docHtml(j.doc)}</div>` + (j.report ? `<button type="button" class="btn sm" data-as="rep" data-rep="${esc(j.report)}" data-from="${esc(j.from || '')}" data-to="${esc(j.to || '')}">Open this report in Reports</button>` : '');
  return q + h + asRate(it) + '</div>';
}
// "Was this helpful?" under every answer. A thumbs down opens one optional line: what did you want?
function asRate(it) {
  if (!it.a || !it.a.qid) return '';
  if (it.rated === 'up') return '<div class="asrate hint">Thanks.</div>'; if (it.rated === 'down') return '<div class="asrate hint">Thanks. The owner can see what you were looking for.</div>';
  const i = ASK.items.indexOf(it);
  if (it.askWant) return `<div class="asrate"><label class="hint">What did you want? (optional)<br><input class="aswant" id="asWant" maxlength="140" placeholder="For example: rooms that need a deep clean"></label> <button type="button" class="btn sm" data-as="rate" data-i="${i}" data-v="-1">Send</button></div>`;
  return `<div class="asrate"><span class="hint">Was this helpful?</span> <button type="button" class="btn sm asup" data-as="rate" data-i="${i}" data-v="1" aria-label="Helpful">👍</button> <button type="button" class="btn sm asdn" data-as="ask-want" data-i="${i}" aria-label="Not helpful">👎</button></div>`;
}
async function asRateSend(i, v) {
  const it = ASK.items[i]; if (!it || !it.a || !it.a.qid) return; const want = v === -1 ? (($('#asWant') || {}).value || '') : '';
  try { await api('/assist/vote', { id: it.a.qid, vote: v, want }); it.rated = v === 1 ? 'up' : 'down'; it.askWant = false; } catch (e) { toast(e.message); } asDraw();
}
async function asSend(text) {
  text = String(text || '').trim(); if (ASK.busy) return; const inp = $('#asQ'), last = ASK.items[ASK.items.length - 1]; if (text.length < (last && last.a && (last.a.need || last.a.help) && !last.a.card ? 1 : 3)) { if (inp) inp.focus(); return; }
  if (typeof scFromAsk === 'function' && scFromAsk(text)) { if (inp) inp.value = ''; return; }   // "104 king 103 double": setupchat.js
  ASK.busy = true; if (inp) inp.value = ''; const it = { q: text, wait: true }; ASK.items.push(it); asDraw(); const go = $('#asGo'); if (go) go.disabled = true;
  const prev = ASK.items[ASK.items.length - 2], need = prev && prev.a && prev.a.need && !prev.a.card ? prev.a.need : null;   // answering the question just asked ("cash", "201")
  try { it.a = await hlpAsk(text, need); } catch (e) { it.a = { ok: false, error: e.message }; }
  it.wait = false; ASK.busy = false; asDraw(); const g = $('#asGo'); if (g) g.disabled = false;
}
document.addEventListener('submit', e => { if (e.target && e.target.id === 'asForm') { e.preventDefault(); run(() => asSend(($('#asQ') || {}).value)); } });
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-as]'); if (!el) return; e.preventDefault(); const a = el.dataset.as;
  if (a === 'open') return asOpen();
  if (a === 'close') return asClose();
  if (a === 'ex') return run(() => asSend(el.dataset.q));
  if (a === 'rate') return run(() => asRateSend(+el.dataset.i, +el.dataset.v));
  if (a === 'copy') { const t = el.previousElementSibling; if (t) { t.select(); try { navigator.clipboard.writeText(t.value).then(() => toast('Copied.'), () => { document.execCommand('copy'); toast('Copied.'); }); } catch (e) { document.execCommand('copy'); toast('Copied.'); } } return; }
  if (a === 'do') { const it = ASK.items[+el.dataset.i]; if (!it || !it.a || !it.a.card || it.busy || it.done) return; const k = it.a.card; it.busy = true; it.err = ''; asDraw();
    return (async () => { try { const r = await op(k.op, k.args); it.done = true; it.undo = (r && r.undo) || ''; if (typeof refresh === 'function') refresh(); } catch (e) { it.err = e.cancelled ? '' : e.message; } it.busy = false; asDraw(); })(); }
  if (a === 'undo') { const it = ASK.items[+el.dataset.i]; if (!it || !it.undo || it.busy) return; it.busy = true; it.err = '';
    return (async () => { try { await op('otaChat', { act: 'undo', id: it.undo }); it.undo = ''; it.undone = true; if (typeof refresh === 'function') refresh(); } catch (e) { it.err = e.message; } it.busy = false; asDraw(); })(); }
  if (a === 'nodo') { const it = ASK.items[+el.dataset.i]; if (it && it.a) { it.a.card = null; it.a.summary = 'Cancelled. Nothing was changed.'; } return asDraw(); }
  if (a === 'ask-want') { const it = ASK.items[+el.dataset.i]; if (it) { it.askWant = true; asDraw(); const w = $('#asWant'); if (w) w.focus(); } return; }
  if (a === 'res') { asClose(); return run(() => openRes(el.dataset.id)); }
  if (a === 'aigo') { asClose(); if (typeof aiOpen !== 'function') return; aiOpen(); const t = $('#aiText'); if (t) { t.value = el.dataset.t || ''; AIX.text = t.value; } return; }
  if (a === 'go') return hlpGo(el.dataset.go);
  if (hlpClick(a, el)) return;
  if (a === 'rep') { asClose(); view.name = 'reports'; view.rep = el.dataset.rep; view.repLabel = ''; view.repStage = 'result'; view.opt = {}; repDefaults(); if (el.dataset.from) { view.from = el.dataset.from; view.to = el.dataset.to || el.dataset.from; } return render(); }
});
