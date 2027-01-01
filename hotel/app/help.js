// Hotel Desk: "Help" (owner, Dec 23 2026). Loaded after assistant.js, so it shares ASK, asOpen, asDraw, asOn and app.js's helpers.
//  - Help lives in the Ask Hotel Desk box: the written how-to guide (cloud/src/hotel-help.js) for every hotel and login.
//  - It knows the page, the open window and the red message on the screen. Those are compared HERE, in the browser, with the guide:
//    a red message (it may name a guest) is never sent anywhere.
//  - "Show me a picture": a photo or screenshot, shrunk here, goes to the owner's AI PC only after the person said yes once.
// Buttons use data-as (the click handler is in assistant.js, which calls hlpClick for the ones added here).
'use strict';
const HLP = { data: null, for: '', at: 0, all: false, pend: '' };
const HLP_CONSENT = 'The picture goes to the software owner\'s AI computer to read the words on it. It is not kept. Do not photograph a guest\'s ID or card.';
const hlpKey = () => 'hd_helpphoto_' + ((S && S.me && S.me.username) || '');
const hlpSaidYes = () => { try { return localStorage.getItem(hlpKey()) === 'yes'; } catch (e) { return false; } };
const hlpSayYes = () => { try { localStorage.setItem(hlpKey(), 'yes'); } catch (e) { /* it is asked again next time */ } };
const hlpPhone = () => typeof phOn === 'function' && phOn();
const hlpTopic = id => ((HLP.data || {}).topics || []).find(t => t.id === id);

async function hlpLoad(fresh) {
  const who = S.me.username + '|' + S.config.name;
  if (!fresh && HLP.data && HLP.for === who && Date.now() - HLP.at < 60e3) return HLP.data;
  HLP.data = await api('/help/topics'); HLP.for = who; HLP.at = Date.now(); return HLP.data;
}
// Where the person is: the open window, else the page.
function hlpWhere() {
  const keys = [], t = [...document.querySelectorAll('#modal > .mback:not(#asBox) .mtitle')].pop();
  if (t) keys.push('win:' + t.textContent.trim());
  if (hlpPhone()) keys.push('ph:' + PH.screen); else keys.push(view.name === 'setup' ? 'setup/' + (view.setup || '') : 'view:' + view.name);
  return keys;
}
// Topics that fit this place and this red message, best first.
function hlpHere(keys, errText) {
  const e = String(errText || '').toLowerCase();
  return ((HLP.data || {}).topics || []).map((t, i) => {
    let s = 0;
    if (e && t.errs.some(x => e.includes(x))) s += 20;
    keys.forEach(k => { if (t.screens.includes(k)) s += k.startsWith('win:') ? 10 : 5; });
    return { t, s, i };
  }).filter(x => x.s).sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.t);
}
const hlpAt = () => { const a = hlpHere(HLP.keys || hlpWhere(), '')[0]; return a ? a.id : ''; };
const hlpItem = (t, note) => ({ q: '', a: { ok: true, summary: t.title, help: { id: t.id, title: t.title, steps: t.steps, tip: t.tip, go: t.go, note: note || '' } } });
const hlpDoes = id => { const t = hlpTopic(id), d = t && t.act; return d && !(d.setup && !(typeof scMay === 'function' && scMay())) ? d : null; };

// Open Help. `err`: the red message next to the button that was pressed. `id`: one topic.
async function hlpOpen(o) {
  o = o || {}; if (!S) return;
  const keys = hlpWhere();
  if (!asBox()) { if (typeof PV === 'object') PV.helpOpen = false; asOpen(); }
  HLP.keys = keys; HLP.all = false;
  try { await hlpLoad(); } catch (e) { toast(e.message, true); return; }
  if (o.id && hlpTopic(o.id)) ASK.items.push(hlpItem(hlpTopic(o.id)));
  else if (o.err) {
    const here = hlpHere(keys, o.err);
    if (here.length) { const it = hlpItem(here[0], 'This is about the red message on your screen.'); it.a.nearest = here.slice(1, 4).map(t => ({ id: t.id, title: t.title })); ASK.items.push(it); }
    else ASK.items.push({ q: '', a: { ok: true, matched: false, summary: 'Type what you were trying to do, or show me a picture of the screen.', nearest: [] } });
  } else ASK.start = true;
  asDraw(); ASK.start = false;
}

// The top of an empty chat (and what a Help button shows): this page, a picture, all guides.
function hlpStart() {
  const d = HLP.data; if (!d) return '';
  const here = hlpHere(HLP.keys || [], '').slice(0, 4), chip = t => `<button type="button" class="asx" data-as="topic" data-id="${esc(t.id)}">${esc(t.title)}</button>`;
  return `<div class="hlpstart">${here.length ? `<p class="hint">For the page you are on:</p><div class="asex">${here.map(chip).join('')}</div>` : ''}
    ${d.ask ? '<button type="button" class="btn blue hlpbig" data-as="pick">📷 Show me a picture of where you are stuck</button>' : ''}
    ${typeof sgHelpBtn === 'function' ? sgHelpBtn() : ''}
    ${typeof pvHelpBtn === 'function' ? pvHelpBtn() : ''}
    <button type="button" class="btn hlpbig" data-as="all">${HLP.all ? 'Hide the how-to list' : '📖 All how-to guides'}</button>
    ${HLP.all ? `<div class="asex">${d.topics.map(chip).join('')}</div>` : ''}</div>`;
}
// Parts of one answer that only Help has.
function hlpExtra(j) {
  let h = '';
  if (j.cannot) h += '<div class="ainote">I cannot do this one for you. These are the steps.</div>';
  if (j.offline || (j.matched === false && j.note)) h += `<div class="ainote">${esc(j.note)}</div>`;
  if (j.offAI) h += `<div class="ainote">The AI is off, because this hotel is private. The written how-to steps still work without it.</div>`
    + (HLP.data && HLP.data.owner ? '<button type="button" class="btn blue hlpbig" data-pv="open">Open “Who can see my hotel”</button>' : '<div class="hint">The owner can turn it on in Setup › Who can see my hotel.</div>');
  if (j.consent) h += `<img class="hlpthumb" src="${esc(HLP.pend)}" alt="Your picture"><div class="hlpconsent">${esc(HLP_CONSENT)}</div><div class="ascardb"><button type="button" class="btn green" data-as="yes">OK, send the picture</button> <button type="button" class="btn" data-as="no">No, do not send</button></div>`;
  if (j.nearest && j.nearest.length) h += `<p class="hint">${j.matched === false ? 'Closest how-to guides:' : 'Or did you mean:'}</p><div class="asex">${j.nearest.map(t => `<button type="button" class="asx" data-as="topic" data-id="${esc(t.id)}">${esc(t.title)}</button>`).join('')}</div>`;
  return h;
}
const hlpSteps = steps => `<ol class="ashelp">${steps.map(x => `<li>${esc(x).replace(/&quot;(.+?)&quot;/g, '<b>$1</b>')}</li>`).join('')}</ol>`;

// A question typed in the box. The guide goes first: a "how do I / I am stuck" question never reaches any AI.
async function hlpAsk(text, need, before) {
  if (!HLP.data) await hlpLoad();
  const at = hlpAt();
  const last = [...ASK.items].reverse().find(x => x.a && x.a.help), lastId = last ? last.a.help.id : '', prev = ASK.items[ASK.items.length - 2];
  if (prev && prev === last && hlpDoes(lastId) && /^(yes|yes please|yeah|yep|yup|sure|ok|okay|please|please do|go ahead|do it|you do it)[ .!]*$/i.test(text)) return hlpDo(lastId, true);
  if (!need || /\bhow (do|to|can)\b/i.test(text)) { const g = await api('/help/ask', { q: text, mode: 'ask', at, last: lastId, ...(before ? { prev: before } : {}) }); if (g.matched) { if (g.doit && g.help && hlpDoes(g.help.id)) return hlpDo(g.help.id, true); return g; } }
  await hlpLoad(true);   // the owner may have just switched the AI on or off
  if (HLP.data.ask && HLP.data.ai) return api('/assist/ask', { q: text, ...(need ? { need } : {}), ...(before ? { prev: before } : {}) });
  if (HLP.data.ask) { const x = await api('/help/act', { q: text, ...(need ? { need } : {}), ...(before ? { prev: before } : {}) }); if (x.matched) return x; if (need) return { ok: true, summary: 'I did not get that. Say it like the example, or ask me something else.', need }; }
  const g = await api('/help/ask', { q: text, mode: 'help', at, last: lastId });
  const off = HLP.data.ask && !HLP.data.ai;
  if (g.matched) return { ...g, offAI: off };
  return { ...g, summary: 'I do not have written steps for that. Try other words, or pick one below.', offAI: off };
}

/* ---------- a picture ---------- */
// Smaller and as JPEG, so it is quick to send and no bigger than the AI PC takes.
async function hlpShrink(file) {
  let img; try { img = await createImageBitmap(file); }   // no blob: address: the site's security rules do not allow one for pictures
  catch (e) { throw new Error('That file is not a picture I can open. Take a photo or a screenshot.'); }
  for (const [max, q] of [[1600, .82], [1300, .75], [1000, .7], [800, .6]]) {
    const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/jpeg', q); if (out.length < 1400000) return out;
  }
  throw new Error('That picture is too big. Take a screenshot instead.');
}
async function hlpPicture(file) {
  if (!file || !/^image\//.test(file.type) || ASK.busy || !asBox()) return;
  try {
    await hlpLoad(true);
    if (!HLP.data.ask) return toast('Type your question instead.', true);
    if (!HLP.data.ai) { ASK.items.push({ q: '📷 My picture', a: { ok: true, offAI: true, summary: 'I cannot read pictures in this hotel yet. Your picture was not sent.', nearest: hlpHere(HLP.keys || [], '').slice(0, 3).map(t => ({ id: t.id, title: t.title })) } }); return asDraw(); }
    HLP.pend = await hlpShrink(file);
  } catch (e) { return toast(e.message, true); }
  ASK.items = ASK.items.filter(x => !(x.a && x.a.consent));
  if (hlpSaidYes()) return hlpSend();
  ASK.items.push({ q: '', a: { ok: true, consent: true, summary: 'Before the first picture:' } }); asDraw();
}
async function hlpSend() {
  const image = HLP.pend; HLP.pend = ''; if (!image || ASK.busy) return;
  const inp = $('#asQ'), typed = inp ? inp.value.trim() : '';
  ASK.busy = true; const it = { q: '📷 My picture' + (typed ? ': ' + typed : ''), wait: 'Reading the words on your picture… (this can take up to a minute)' }; ASK.items.push(it); if (inp) inp.value = ''; asDraw();
  try { it.a = await api('/help/photo', { image, consent: true, q: typed, at: hlpAt() }); if (it.a.matched === false && !it.a.summary) it.a.summary = 'I am not sure.'; }
  catch (e) { it.a = { ok: false, error: e.message }; }
  it.wait = false; ASK.busy = false; asDraw();
}

/* ---------- "Do it for me" (owner, Dec 24 2026) ----------
   Rooms, prices, taxes, address and logins: the set-up chat, at that question. Check out, payments ...: it asks for what is missing and then shows
   the usual card with Confirm. `reply` = give the answer back for the message being sent, instead of adding a new one. */
const hlpOffer = hp => hlpDoes(hp.id) ? `<div class="hlpoffer"><b>Do you want me to take care of it for you?</b><button type="button" class="btn green" data-as="forme" data-id="${esc(hp.id)}">Yes, do it for me</button></div>` : '';
function hlpDo(id, reply) {
  const d = hlpDoes(id); if (!d) return reply ? hlpItem(hlpTopic(id)).a : null;
  if (d.need) { const a = { ok: true, summary: d.ask, need: { action: d.need } }; if (!reply) { ASK.items.push({ q: 'Yes, do it for me', a }); asDraw(); const q = $('#asQ'); if (q) q.focus(); } return a; }
  const a = { ok: true, summary: d.setup ? 'OK, I opened the set-up chat for you.' : 'OK, I opened it for you.' };
  if (document.querySelector('#modal > .mback:not(#asBox)')) { const b = { ok: true, summary: 'Close the window behind this one first, then I can do it for you.' }; if (!reply) { ASK.items.push({ q: '', a: b }); asDraw(); } return b; }
  setTimeout(() => { asClose(); if (d.setup) run(() => scOpen('', d)); else hlpGo(d.open === 'ai' && !(HLP.data && HLP.data.ai) ? 'walkin' : d.open); }, 0);
  return a;
}

/* ---------- "Take me there" ---------- */
function hlpGo(go) {
  asClose();
  // a window that is in the way (the red message was in it) is left open: closing it could lose what was typed
  if (document.querySelector('#modal > .mback')) return toast('Close this window first, then press the button again.', true);
  if (hlpPhone()) {
    const ph = { home: 'home', arrivals: 'arr', departures: 'out', find: 'find' }[go];
    if (ph) return phGo(ph);
    if (go !== 'walkin' && go !== 'newres' && go !== 'ai') { phSetPref('full'); view.name = 'home'; render(); toast('Showing the full screens. To go back: your name › Phone screen.'); }
  }
  if (go === 'ai') return typeof aiOpen === 'function' && aiOpen();
  if (go === 'walkin') return openNew('walkin');
  if (go === 'newres') return openNew('new');
  if (go === 'whosees') return typeof pvOpen === 'function' && run(() => pvOpen());
  const act = { shift: 'shift', blockNew: 'blockNew', find: 'findOpen' }[go];
  if (act) { const b = document.querySelector(`header [data-act="${act}"]`); return b && b.click(); }
  if (go.startsWith('setup/')) { view.name = 'setup'; view.setup = go.slice(6); SD = null; return render(); }
  if (go.startsWith('channels:')) { CHN.tab = go.slice(9); CHN.open = ''; view.name = 'channels'; return render(); }
  view.name = go; if (go === 'reports') { view.repStage = 'list'; view.rep = ''; view.repQ = ''; } return render();
}

// called by assistant.js for the Help buttons
function hlpClick(a, el) {
  if (a === 'help') { run(() => hlpOpen({ id: el.dataset.id })); return true; }
  if (a === 'helpme') { const p = el.previousElementSibling, err = p && p.classList.contains('err') ? p.textContent : el.dataset.err || ''; run(() => hlpOpen({ err })); return true; }
  if (a === 'forme') { hlpDo(el.dataset.id); return true; }
  if (a === 'topic') { const t = hlpTopic(el.dataset.id); if (t) { ASK.items.push(hlpItem(t)); asDraw(); } return true; }
  if (a === 'all') { HLP.all = !HLP.all; ASK.start = true; asDraw(); ASK.start = false; return true; }
  if (a === 'pick') { const f = $('#hlpFile'); if (f) f.click(); return true; }
  if (a === 'yes') { hlpSayYes(); ASK.items = ASK.items.filter(x => !(x.a && x.a.consent)); run(hlpSend); return true; }
  if (a === 'no') { HLP.pend = ''; ASK.items = ASK.items.filter(x => !(x.a && x.a.consent)); ASK.items.push({ q: '', a: { ok: true, summary: 'The picture was not sent. Type your question instead.' } }); asDraw(); return true; }
  return false;
}
document.addEventListener('change', e => { if (e.target && e.target.id === 'hlpFile') { const f = e.target.files[0]; e.target.value = ''; run(() => hlpPicture(f)); } });
document.addEventListener('paste', e => { if (!asBox()) return; const f = [...((e.clipboardData || {}).files || [])].find(x => /^image\//.test(x.type)); if (f) { e.preventDefault(); run(() => hlpPicture(f)); } });
const hlpDrag = e => !!(asBox() && e.target.closest && e.target.closest('#asBox') && e.dataTransfer && [...e.dataTransfer.types].includes('Files'));
document.addEventListener('dragover', e => { if (hlpDrag(e)) e.preventDefault(); });
document.addEventListener('drop', e => { if (hlpDrag(e)) { e.preventDefault(); run(() => hlpPicture(e.dataTransfer.files[0])); } });

/* ---------- "Need help with this?" under red messages, on Setup pages, and next to a red pop-up ---------- */
function hlpMarks() {
  if (!S) { const c = $('#hlpChip'); if (c) c.remove(); return; }
  for (const b of document.querySelectorAll('.hlpme')) { const p = b.previousElementSibling; if (!p || !p.classList.contains('err') || !p.textContent.trim()) b.remove(); }
  for (const el of document.querySelectorAll('#app .err, #modal .err')) {
    if (el.id === 'wkDue' || el.closest('#asBox') || !el.textContent.trim()) continue;
    const n = el.nextElementSibling; if (n && n.classList.contains('hlpme')) continue;
    el.insertAdjacentHTML('afterend', '<button type="button" class="hlpme" data-as="helpme">Need help with this?</button>');
  }
  const m = $('main');
  if (m && !hlpPhone() && view.name === 'setup' && view.setup && !m.querySelector('.hlppage')) { const h = m.querySelector('h1,h2'); if (h) h.insertAdjacentHTML('afterend', '<button type="button" class="hlppage" data-as="helpme">❓ Need help with this page?</button>'); }
  const t = $('#toast'); let chip = $('#hlpChip');
  if (t && t.classList.contains('bad') && t.style.display !== 'none' && !asBox()) {
    if (!chip) { document.body.insertAdjacentHTML('beforeend', '<button type="button" id="hlpChip" data-as="helpme">Need help with this?</button>'); chip = $('#hlpChip'); }
    if (chip.dataset.err !== t.textContent) chip.dataset.err = t.textContent;
  } else if (chip) chip.remove();
}
let hlpTimer = 0;
document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => { if (!hlpTimer) hlpTimer = setTimeout(() => { hlpTimer = 0; hlpMarks(); }, 120); }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'class'] }));
