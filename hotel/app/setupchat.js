// Hotel Desk: "Set it up by chat" (Dec 24 2026). A chat window that asks one plain question at a time (rooms, prices, address, taxes, staff logins),
// shows every change as a card, and saves only after "Yes, do it". The server side is cloud/src/hotel-setupchat.js (op setupChat).
// Loaded after app.js, voice.js and assistant.js. Every button uses data-sc="...". The chat lives only in this page: nothing of it is stored.
'use strict';
const SC = { hotel: '', items: [], changes: [], answers: {}, stamp: '', card: null, q: null, step: '', state: null, skip: {}, busy: false, saved: null, photo: null };
// SC.visit = { id, name }: setup help, the seller's chat for a private hotel he has NOT opened (Hotels > "Set up rooms"). Same window,
// every request goes to /setupvisit/<id>, where the server allows the set-up chat and nothing else (cloud/src/hotel-setupvisit.js).
const scMay = () => SC.visit && !S ? true : !!S && !!S.me && can('setup') && !(typeof offIsDown === 'function' && offIsDown());
const scOp = a => SC.visit ? api('/setupvisit/' + SC.visit.id + '/op', { op: 'setupChat', a }) : op('setupChat', a);
function scVisit(id) {
  const h = typeof M !== 'undefined' && M && M.hotels.find(x => x.id === id); if (!h) return;
  SC.visit = { id, name: h.name }; return run(() => scOpen());
}
const scBig = () => scMay() ? `<button type="button" class="scbig" data-sc="open"><span aria-hidden="true">💬</span><span><b>Set it up by chat</b><small>Just say your rooms and prices. It does the typing.</small></span></button>` : '';
const scSetupBtn = tab => ['rooms', 'types', 'taxes'].includes(tab) && scMay() ? `<div class="bar scbar"><button type="button" class="btn blue" data-sc="open">💬 Set it up by chat</button></div>` : '';

// From Ask Hotel Desk: does the sentence set the hotel up ("104 king 103 double"), and is not a question or an order about a guest?
function scLooks(text) {
  const t = String(text || '').toLowerCase().trim();
  if (/\b(otas?|o t a|online|on line|walk ?-?ins?|walking|booking sites?|expedia|booking\.com|agoda|airbnb|front desk only|web ?sites?|direct bookings?|book direct|booking page|everywhere)\b/.test(t)) return false;   // who may rent a room: hotel-otachat.js
  // a date or a day ("kings $79 on new years eve") or money for a guest is an order, never set-up (same line as SC_DATED on the server)
  const dated = /\b(today|tonight|todays|tonights|tomorrow|tomorow|tommorow|tommorrow|tmrw|tomorrows|yesterday|week[ -]?ends?|next week|(mon|tues|wednes|thurs|fri|satur|sun)days?|(on|this|next|for) (mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)|new[ -]?years?( eve| day)?|christmas|xmas|thanksgiving|halloween|valentines?|easter|(memorial|labou?r) day|(fourth|4th) of july|holidays?|(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\.? (\d{1,2}(st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twenty[ -]?\w+|thirty([ -]?first)?|thirtieth)|\d{1,2}(st|nd|rd|th)? (of )?(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)|the \d{1,2}(st|nd|rd|th)(?! floor)|\d{1,2}\/\d{1,2}(\/\d{2,4})?|20\d\d-\d\d-\d\d)\b/i;
  if (dated.test(t) || /\b(owes?|folio|post|collect|tip)\b/.test(t)) return false;
  if (!t || /\?|^(who|which|what|how|when|where|is|are|was|were|does|did|do i|can|show|list|find|any)\b/.test(t)) return false;
  if (/\b(check|checked|charge|refund|extend|move|moved|reservation|book|booking|clean|dirty|ready|guests?|pay|paid|deposit|balance|cancel|arrivals?|departures?|report|translate|reply|write|draft|answer|nights?|week|month|tonight|adults?|stay|audit|order|blocking|shift|cash|visa|broken|revenue|sold|weekend|today|tomorrow|(mon|tues|wednes|thurs|fri|satur|sun)day|block|wedding|group|walk|same|raise|lower|print|e-?mail|note|remind|work ?order|assign|out of order)\b/.test(t)) return false;
  return /\bset ?up (my )?(hotel|rooms)\b/.test(t) || /\d[^?]*\b(kings?|queens?|doubles?|suites?)\b|\b(kings?|queens?|doubles?|suites?)\b[^?]*\d/.test(t) || /\btax(es)? (is|are)\b|(%|percent)[^?]*\btax\b/.test(t)
    || /\b(remove|delete) (the )?(sample rooms|rooms? \w*\d)/.test(t) || /^(room )?\w?\d+ should be \w?\d+$/.test(t) || /\bchange all \w+( \w+)? to \w+/.test(t) || /\bour (hotel )?(phone|address)( number)? is\b/.test(t)
    || /\badd (my |a |an )?(manager|front desk|housekeeper|night auditor)\b[^?]*@/.test(t) || /\d[^?]*\b(handicap|accessible|non ?smoking|smoking)\b/.test(t);
}
function scFromAsk(text) { if (!scMay() || !scLooks(text)) return false; asClose(); run(() => scOpen(text)); return true; }

async function scOpen(text, start) {
  if (S) SC.visit = null;   // inside a hotel it is always that hotel's own chat
  if (!scMay()) return;
  if (!SC.visit && view.name === 'setup' && typeof sdLeave === 'function' && !(await sdLeave())) return;   // words typed in the Setup table are saved or dropped first
  const key = SC.visit ? 'visit|' + SC.visit.id : S.config.name + '|' + S.me.email;
  if (SC.hotel !== key) Object.assign(SC, { hotel: key, state: null, items: [], changes: [], answers: {}, card: null, q: null, step: '', skip: {}, saved: null, photo: null, busy: false, last: null });
  if (!$('#scBox')) {
    $('#modal').innerHTML = `<div class="mback" id="scBox"><div class="mbox scbox" role="dialog" aria-label="Set up by chat"><div class="schead">${SC.visit ? `<span class="scvt"><b>${esc(SC.visit.name)}</b><small>Setup help. You have not opened this hotel; its owner sees every change.</small></span>` : '<b>Set it up by chat</b>'}<button type="button" class="scx" data-sc="close" aria-label="Close">✕</button></div>
      <div id="scLog" class="sclog" aria-live="polite"></div>
      <form id="scForm" class="scform"><textarea id="scQ" rows="1" maxlength="6000" placeholder="${SC.visit ? 'Type here' : 'Type or talk'}" aria-label="Your message"></textarea>${typeof micBtn === 'function' && !SC.visit ? micBtn('scQ', true) : ''}<button type="submit" class="btn blue" id="scGo">Send</button></form>
      <div class="scfoot"><button type="button" class="btn sm" data-sc="skip">Skip this question</button><span id="scPhoto"></span><input type="file" id="scFile" accept="image/*" hidden></div></div></div>`;
  }
  scDraw();
  if (start && !SC.card && !SC.q) await scWork(async () => {   // from Help, "Yes, do it for me": go to that question at once
    SC.state = (await scOp({ act: 'state' })).state; if (!SC.items.length) scSay('Nothing is saved until you press “Yes, do it”.'); SC.step = start.setup; delete SC.skip[start.setup]; scSay(start.ask); });
  else if (!SC.items.length) await scWork(async () => { await scNext(true); }); else if (!SC.card && !SC.q) await scWork(() => scNext(false, true));
  if (text) await scSend(text); else if (!matchMedia('(pointer: coarse)').matches) { const q = $('#scQ'); if (q) q.focus(); }
}
const scClose = () => { const b = $('#scBox'); if (b) b.remove(); if (SC.visit) { SC.visit = null; return run(() => masterLoad()); } render(); };
const scSay = (text, extra) => SC.items.push({ bot: text, ...(extra || {}) });
async function scWork(fn) {
  if (SC.busy) return; SC.busy = true; scDraw();
  try { await fn(); } catch (e) { if (!e.cancelled) scSay(e.message, { bad: true }); if (SC.visit && (e.status === 403 || e.status === 404)) { SC.changes = []; SC.card = null; SC.q = null; SC.saved = null; } }
  SC.busy = false; scDraw();
}

/* ---------- what is done, and the next question ---------- */
const SC_STEPS = ['rooms', 'prices', 'address', 'taxes', 'logins'];
const scBoss = () => !SC.visit && (S.me.master || ['owner', 'manager'].includes(S.me.role));
async function scNext(hello, quiet) {
  const st = SC.state = (await scOp({ act: 'state' })).state;
  let users = 0; if (scBoss()) { try { users = (await api('/account/users')).users.length; } catch (e) { /* skip that question */ } }
  st.done.logins = !scBoss() || users > 1;
  const step = SC_STEPS.find(k => !st.done[k] && !SC.skip[k] && !(k === 'prices' && !st.rooms)) || '';
  if (quiet && step === SC.step) return;
  if (hello) scSay((SC.visit ? 'You are setting up “' + SC.visit.name + '”: rooms, prices, taxes, address and phone. Send a photo of its room list or type it.' : 'Hi! Tell me about your hotel in your own words and I set it up for you.') + ' Nothing is saved until you press “Yes, do it”.' + (st.rooms && !st.fresh ? (SC.visit ? ' It has ' : ' You have ') + st.rooms + (st.rooms === 1 ? ' room' : ' rooms') + ' now.' : ''));
  SC.step = step;
  if (!step) return scReady(st);
  const names = st.needPrices.map(t => t.name), list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0] || '';
  const ex = { rooms: ['101 to 110 king, 111 to 120 two queens', '104 king, 103 double'], prices: [names.length ? names.map((n, i) => n.toLowerCase() + ' is ' + (59 + i * 10) + '.99').slice(0, 2).join(', ') : st.examples.prices], address: [st.examples.address], taxes: [st.examples.taxes, 'no tax'], logins: [st.examples.logins] }[step];
  const q = SC.visit ? { rooms: 'Which room numbers does it have, and what kind of room is each one?', prices: 'What is the price a night for ' + list + '?', address: 'What is the hotel’s address and phone number?', taxes: 'What taxes does it charge on a room?' }[step]
    : { rooms: 'Which room numbers do you have, and what kind of room is each one?', prices: 'What do you charge a night for ' + list + '?', address: 'What is your hotel’s address and phone number? They go on receipts.', taxes: 'What taxes do you charge on a room?', logins: 'Do you want a login for someone who works with you? Say their name, job and e-mail.' }[step];
  scSay(q, { ex, photo: step === 'rooms', note: step === 'rooms' ? 'You can also paste a list.' : '', sa: SC.visit ? '' : 'step:' + step /* SET-UP AI HELPERS (setupai.js): its button for this question */ });
}
function scReady(st) {
  const kinds = st.types.map(t => t.n + ' ' + t.name).join(', '), skipped = SC_STEPS.filter(k => SC.skip[k] && !st.done[k]).map(k => ({ rooms: 'rooms', prices: 'prices', address: 'address and phone', taxes: 'taxes', logins: 'staff logins' })[k]);
  if (!st.rooms) return scSay('There are no rooms yet. When you are ready, tell me the numbers, like “101 to 120 king”.');
  scSay((SC.visit ? 'Set up so far: ' : 'Your hotel is ready: ') + st.rooms + (st.rooms === 1 ? ' room' : ' rooms') + ' (' + kinds + ').', { ready: !SC.visit, note: (skipped.length ? 'Skipped for now: ' + skipped.join(', ') + (SC.visit ? '. ' : '. You find them in Setup. ') : '') + 'You can still tell me changes, like “104 should be 105”.' });
}

/* ---------- a message ---------- */
async function scSend(text) {
  text = String(text || '').trim(); if (!text || SC.busy) return;
  const box = $('#scQ'); if (box) { box.value = ''; scGrow(box); }
  SC.items.push({ me: text });
  const low = text.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(ok|okay) (?=next|done|skip|finish|undo)/, '');
  if (/^(undo|undo it|undo that|undo last|go back|never ?mind|nvm|put it back)$/.test(low)) return scBack();
  if (SC.card && !SC.q && /^(yes|yes do it|do it|yes please|yep|yeah|save|save it)$/.test(low)) return scYes();
  if (/^(ok|okay|k|cool|great|good|nice|perfect|awesome|thanks|thank you|thank u|thx|ty|ok thanks|ok thank you|great thanks|thank you so much)$/.test(low)) return scThanks(/th|ty/.test(low));
  if (SC.card && !SC.q && /^(no|nope|cancel|dont|no thanks)$/.test(low)) return scNo();
  if (/^(skip|skip it|skip this|skip that|skip for now|next|next one|next question|later|not now|pass)$/.test(low)) return scSkip(true);
  if (/^(done|im done|i am done|all done|finish|finished|nothing else|thats all|thats it|no more|im good)$/.test(low)) return scDone();
  await scWork(async () => scShow(await scOp({ act: 'read', text, changes: SC.changes, answers: SC.answers, ask: SC.q ? SC.q.id : '', step: SC.step, last: scLast() })));
}
// the kind of the last change, for "101 and 102 too"
const scLast = () => { const x = [...SC.changes].reverse().find(c => c.do === 'rooms' && c.kind); return x ? { kind: x.kind, flags: x.flags } : SC.last || null; };
function scShow(j) {
  if (j.aside) {   // a how-to question: answered, and what was on the table stays
    if (j.help) for (const n of (j.notes || []).splice(0)) scSay(n);
    if (j.help) scSay(j.help.title, { steps: j.help.steps, note: j.help.tip });
    for (const n of j.notes || []) scSay(n);
    if (SC.q) scSay(SC.q.text, { q: SC.q }); else if (SC.card) SC.items.push({ card: SC.card });
    return;
  }
  SC.changes = j.changes; SC.answers = j.answers; SC.stamp = j.stamp; SC.q = j.question; SC.card = j.card && j.card.lines.some(l => l.k !== 'same') ? j.card : null;
  if (j.unknown && j.unknown.length) scSay('I did not understand: “' + j.unknown.join('”, “') + '”.', { bad: true, note: 'Say it like: “' + j.example + '”.' });
  for (const n of j.notes || []) scSay(n);
  if (SC.q) return scSay(SC.q.text, { q: SC.q, problems: j.card ? j.card.problems : [] });
  if (SC.card) return SC.items.push({ card: SC.card });
  if (j.card && j.card.problems.length) { SC.changes = []; return scSay('I did not change anything.', { problems: j.card.problems }); }
  if (SC.changes.length) { SC.changes = []; return scSay('That is already set up that way. Nothing to change.'); }
  if (!(j.unknown || []).length && !(j.notes || []).length) scSay('I did not find anything to change in that.', { note: 'Say it like: “' + j.example + '”.' });
}
async function scAnswer(i) {
  if (!SC.q || !SC.q.buttons[i] || SC.busy) return; const b = SC.q.buttons[i]; SC.items.push({ me: b.label });
  Object.assign(SC.answers, b.answer);
  await scWork(async () => scShow(await scOp({ act: 'read', text: '', changes: SC.changes, answers: SC.answers, step: SC.step })));
}
async function scSkip(typed) {
  if (SC.busy) return; if (!typed) SC.items.push({ me: 'Skip' });
  if (SC.q && SC.q.id.startsWith('price:')) return scAnswerSkipPrice();
  if (SC.q && SC.q.id.startsWith('pick:')) {   // one room of a photo that was not clear: only that room is left out
    const no = SC.q.id.slice(5); SC.changes = SC.changes.filter(x => !(x.pick && x.nos[0] === no)); SC.q = null; SC.card = null; scSay('OK, I left out room ' + no + '. You can add it later.');
    return scWork(async () => scShow(await scOp({ act: 'read', text: '', changes: SC.changes, answers: SC.answers, step: SC.step })));
  }
  if (SC.q && SC.q.id === 'kind') {   // only the rooms with no kind are left out
    SC.changes = SC.changes.filter(x => !(x.do === 'rooms' && x.nos && !x.kind && !x.flags)); SC.q = null; SC.card = null; scSay('OK, I left those out.');
    if (SC.changes.length) return scWork(async () => scShow(await scOp({ act: 'read', text: '', changes: SC.changes, answers: SC.answers, step: SC.step })));
    return scWork(() => scNext(false));
  }
  if (!SC.card && !SC.q && !SC.step) { scSay('There is nothing left to skip. Tell me any change you want.'); return scDraw(); }
  const had = SC.card || SC.q; SC.changes = []; SC.answers = scKeep(); SC.card = null; SC.q = null; SC.photo = null;
  if (had) scSay('OK, I left that out. Nothing was changed.');
  if (SC.step) SC.skip[SC.step] = true;
  await scWork(() => scNext(false));
}
async function scAnswerSkipPrice() { Object.assign(SC.answers, SC.q.buttons[0].answer); await scWork(async () => scShow(await scOp({ act: 'read', text: '', changes: SC.changes, answers: SC.answers, step: SC.step }))); }
const scKeep = () => SC.answers.double ? { double: SC.answers.double } : {};
// "undo", "go back", "never mind": first what is waiting on the screen, otherwise the last saved change
async function scBack() {
  if (SC.card || SC.q) return scNo();
  if (SC.saved) return scUndo(true);
  scSay('There is nothing to undo here. Tell me what to change instead.'); scDraw();
}
function scThanks(thanked) {
  scSay((thanked ? 'You are welcome.' : 'OK.') + (SC.card && !SC.q ? ' Nothing is saved yet: press “Yes, do it” to save it.' : ''));
  if (SC.q) scSay(SC.q.text, { q: SC.q }); else if (SC.card) SC.items.push({ card: SC.card });
  scDraw();
}
async function scDone() {
  if (SC.card) { scSay('Press “Yes, do it” to save this first, or “No” to drop it.'); SC.items.push({ card: SC.card }); return scDraw(); }
  SC.changes = []; SC.answers = scKeep(); SC.q = null; SC.step = '';
  for (const k of SC_STEPS) SC.skip[k] = true;
  await scWork(() => scNext(false));
}
async function scNo() { SC.changes = []; SC.answers = scKeep(); SC.card = null; SC.q = null; scSay('OK, nothing was changed. Tell me how it should be.'); scDraw(); }
function scFix() { scSay('Tell me what to change, for example “104 is a double” or “remove 113”. Nothing is saved yet.'); scDraw(); const q = $('#scQ'); if (q) q.focus(); }

/* ---------- Yes, do it ---------- */
async function scYes() {
  if (!SC.card || SC.q || SC.busy) return;
  await scWork(async () => {
    const card = SC.card, last = scLast(), j = await scOp({ act: 'apply', changes: SC.changes, answers: SC.answers, stamp: SC.stamp });
    if (j.changed) { scSay('Someone changed the setup while you were looking, so I saved nothing. Here it is again.'); return scShow(j); }
    SC.changes = []; SC.answers = scKeep(); SC.card = null; SC.last = last; card.used = true;
    const done = [...(j.saved || [])], made = [], links = [];
    if ((j.logins || []).length) {
      let have = []; try { have = (await api('/account/users')).users.map(u => String(u.email).toLowerCase()); } catch (e) { scSay('I could not add the logins: ' + e.message, { bad: true }); }
      for (const l of j.logins) {
        if (have.includes(l.email)) { scSay(l.email + ' already has a login here, so I did not change it.'); continue; }
        try { const r = await api('/account/userSave', { email: l.email, name: l.name, role: l.role }); made.push(l); done.push('Login for ' + l.name + ' (' + l.email + ')' + (r.sent ? ': we e-mailed a link to choose a password' : '')); if (!r.sent && r.link) links.push({ email: l.email, link: r.link }); }
        catch (e) { scSay('I could not add ' + l.email + ': ' + e.message, { bad: true }); }
      }
    }
    if (done.length) { SC.saved = { undo: j.undo, made }; SC.items.push({ saved: done, links, key: SC.saved }); }
    await scReload();
    await scNext(false);
  });
}
async function scReload() { if (SC.visit) return; if (view.name === 'setup') SD = null; await refresh(); if (typeof pvLoadUsers === 'function' && typeof PV !== 'undefined' && PV.h) PV.usersAt = 0; }
async function scUndo(typed) {
  const u = SC.saved; if (!u || SC.busy) return; if (!typed) SC.items.push({ me: 'Undo' });
  await scWork(async () => {
    if (u.undo) await scOp({ act: 'undo', id: u.undo });
    for (const l of u.made) await api('/account/userSave', { email: l.email, name: l.name, role: l.role, disabled: true });
    SC.saved = null; SC.changes = []; SC.card = null; SC.q = null;
    scSay('Undone. It is as it was before.' + (u.made.length ? ' The new login is turned off.' : ''));
    await scReload(); await scNext(false);
  });
}

/* ---------- a photo of a room list (only when the hotel may use the AI, and only after a yes) ---------- */
// The photo is read on the AI PC, one piece at a time. Which pieces depends on the program there (act 'photo', way 'check'):
//   'copy'   (version 4) copies a whole list: three pieces that overlap, and the whole photo once more.
//   'strips' (version 3) stops after about 20 lines: small strips of about 8 rows, every row in two strips.
// A photo of a screen or a sheet is never straight, and on a slanted one the reader slips a row (Dec 24 2026: kinds one room off), so every
// piece is turned straight by its own printed lines. The server compares what two pieces say about the same room, and asks when they differ.
const SC_STRIP_ROWS = 8, SC_STRIPS_MAX = 17;
// rows 0..n-1 -> [from, to) pieces. Every row is in two of them, also the first and the last ones.
function scStripPlan(n) {
  let half = SC_STRIP_ROWS / 2; while (Math.floor((n - 1) / half) + 2 > SC_STRIPS_MAX) half++;
  const out = []; for (let s = -half; s < n; s += half) out.push([Math.max(0, s), Math.min(n, s + half * 2)]);
  return out;
}
// ink[y] = how much text there is on line y of a straightened picture -> the rows of print as [top, bottom], or [] when they cannot be told apart
function scRows(ink) {
  const sorted = [...ink].sort((a, b) => a - b), floor = sorted[Math.floor(sorted.length * 0.05)] || 0, high = sorted[Math.floor(sorted.length * 0.9)] || 0;
  if (high - floor < 4) return [];
  const on = floor + (high - floor) * 0.25, bands = [];
  for (let y = 0, from = -1; y <= ink.length; y++) { const t = y < ink.length && ink[y] > on; if (t && from < 0) from = y; else if (!t && from >= 0) { if (y - from >= 4) bands.push([from, y]); from = -1; } }
  if (bands.length < 4) return [];
  const tall = bands.map(b => b[1] - b[0]).sort((a, b) => a - b)[Math.floor(bands.length / 2)];
  return bands.some(b => b[1] - b[0] > tall * 3 + 4) ? [] : bands;
}
// where to cut: strips of the straightened picture as [top, bottom], between the rows, never through one
function scStripCuts(ink) {
  const h = ink.length, rows = scRows(ink);
  if (!rows.length) return scStripPlan(32).map(([a, b]) => [Math.floor(a * h / 32), Math.ceil(b * h / 32)]);   // rows not found: equal slices, still twice over
  const top = i => i ? Math.floor((rows[i - 1][1] + rows[i][0]) / 2) : Math.max(0, rows[0][0] - 8);
  const end = i => i < rows.length - 1 ? Math.ceil((rows[i][1] + rows[i + 1][0]) / 2) : Math.min(h, rows[i][1] + 8);
  return scStripPlan(rows.length).map(([a, b]) => [top(a), end(b - 1)]);
}
// how far the printed lines are off level, in degrees, for the slice of the photo from y0, h high
function scSlant(bmp, y0, h) {
  const W = bmp.width, w = 500, k = w / W, hh = Math.max(20, Math.round(h * k)), c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, y0, W, h, 0, 0, w, hh);
  const d = g.getImageData(0, 0, w, hh).data, L = new Float32Array(w * hh); for (let i = 0; i < w * hh; i++) L[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.6 + d[i * 4 + 2] * 0.1;
  let best = 0, top = -1;
  for (let a = -8; a <= 8.01; a += 0.25) {
    const t = Math.tan(a * Math.PI / 180); let v = 0, p = null;
    for (let y = 0; y < hh; y++) { let s = 0, n = 0; for (let x = 0; x < w; x += 2) { const yy = Math.round(y + (x - w / 2) * t); if (yy >= 0 && yy < hh) { s += L[yy * w + x]; n++; } } if (n < w * 0.4) { p = null; continue; } const m = s / n; if (p !== null) v += (m - p) * (m - p); p = m; }
    if (v > top) { top = v; best = a; }
  }
  return best;
}
// one piece as a JPEG (base64), turned by its slant and small enough to send
function scCrop(source, y0, h, a) {
  const W = source.width;
  for (let max = 1700, q = 0.85; ; max = Math.round(max * 0.8), q = 0.75) {
    const k = Math.min(1, max / W), c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.max(8, Math.round(h * k));
    const g = c.getContext('2d'); g.fillStyle = '#ccc'; g.fillRect(0, 0, c.width, c.height); g.translate(c.width / 2, c.height / 2); g.rotate(-a * Math.PI / 180); g.scale(k, k); g.drawImage(source, -W / 2, -(y0 + h / 2));
    const b = c.toDataURL('image/jpeg', q).split(',')[1]; if (b.length <= 1200000 || max < 700) return b;
  }
}
function scPieces(bmp) {
  const W = bmp.width, H = bmp.height, parts = H / W < 0.4 ? 1 : 3, h = H / (parts - (parts - 1) * 0.22), cuts = [];
  for (let i = 0; i < parts; i++) cuts.push([Math.max(0, Math.min(H - h, i * h * 0.78)), h]);
  if (parts > 1) cuts.push([0, H]);   // and the whole photo once more: every room is read at least twice
  return cuts.map(([y0, ch]) => scCrop(bmp, y0, ch, scSlant(bmp, y0, ch)));
}
function scStrips(bmp) {
  // first the whole photo is turned straight, then its rows are found, then it is cut between rows
  const W = bmp.width, H = bmp.height, a = scSlant(bmp, H * 0.25, H * 0.5), k = Math.min(1, 1700 / W);
  const flat = document.createElement('canvas'); flat.width = Math.round(W * k); flat.height = Math.round(H * k);
  const f = flat.getContext('2d', { willReadFrequently: true }); f.fillStyle = '#ccc'; f.fillRect(0, 0, flat.width, flat.height); f.translate(flat.width / 2, flat.height / 2); f.rotate(-a * Math.PI / 180); f.scale(k, k); f.drawImage(bmp, -W / 2, -H / 2);
  const w = flat.width, d = f.getImageData(0, 0, w, flat.height).data, ink = new Array(flat.height);
  for (let y = 0; y < flat.height; y++) { let n = 0, p = -1; for (let x = Math.round(w * 0.04); x < w * 0.96; x += 2) { const i = (y * w + x) * 4, l = d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1; if (p >= 0 && Math.abs(l - p) > 40) n++; p = l; } ink[y] = n; }
  return scStripCuts(ink).map(([top, bottom]) => scCrop(flat, top, bottom - top, 0));
}
async function scPick(file) {
  if (!file || SC.busy) return; SC.items.push({ me: '📷 My photo' });
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    SC.photo = { pieces: () => scPieces(bmp), strips: () => scStrips(bmp) }; scSay('Send this photo to the AI computer to read the list? It is not kept.', { consent: true });
  } catch (e) { scSay('I could not open that picture. Take a normal photo (JPEG).', { bad: true }); }
  scDraw();
}
const scWait = ms => new Promise(r => setTimeout(r, ms));
async function scSendPhoto(yes) {
  const photo = SC.photo; SC.photo = null; if (!photo || SC.busy) return; SC.items.push({ me: yes ? 'Yes, send it' : 'No' });
  if (!yes) { scSay('OK, the photo was not sent.'); return scDraw(); }
  await scWork(async () => {
    const say = t => { SC.doing = t; scDraw(); };
    say('Looking for the AI PC…');
    let way = (await scOp({ act: 'photo', way: 'check', consent: true })).way;
    for (;;) {
      if (way === 'off') return scSay('The AI PC is off. You can still type the rooms.', { bad: true });
      const strips = way === 'strips', img = strips ? photo.strips() : photo.pieces(), got = [];
      let bad = 0, cut = false, again = false;
      for (let i = 0; i < img.length && !again; i++) {
        const text = 'Reading your photo, part ' + (i + 1) + ' of ' + img.length + '… ' + (strips ? 'The AI PC reads a long list in small pieces, so this can take a few minutes.' : 'This can take a minute or two.');
        for (let tries = 0, waits = 0; ;) {
          say(text);
          let r; try { r = await scOp({ act: 'photo', image: img[i], consent: true, ...(strips ? { way: 'strips' } : {}) }); } catch (e) { if (e.status !== 502) throw e; r = { failed: 'I could not read the photo right now. Send it again in a minute, or type the rooms.' }; }
          if (r.way === 'strips' && !strips) { way = 'strips'; again = true; break; }
          if (!r.failed) { got.push(r.lines || ''); cut = cut || !!r.cut; break; }
          if (r.busy && waits++ < 4) { say('The AI PC is busy with other work. Waiting a little, then part ' + (i + 1) + ' of ' + img.length + ' again…'); await scWait(20000); continue; }
          if (r.off || r.busy) return scSay(r.failed, { bad: true });
          if (++tries < 2) continue;
          if (++bad > 1 || img.length < 2) return scSay(r.failed, { bad: true });   // one piece may fail (its rows are in the next one too); more is half a list
          got.push(''); break;
        }
      }
      if (again) continue;
      if (bad || cut) scSay('One part of the photo could not be read to the end. Count the rooms on the list carefully.', { bad: true });
      return scShow(await scOp({ act: 'read', list: got.join('\n---\n'), twice: strips ? 'strips' : 'copy', changes: SC.changes, answers: SC.answers, step: SC.step }));
    }
  });
  SC.doing = '';
}
// The camera button. In a private hotel the owner first has to allow the AI: his own switch, never turned on from here.
async function scPhotoAsk() {
  if (SC.busy) return; if (!SC.state || !SC.state.ai) { try { SC.state = (await scOp({ act: 'state' })).state; } catch (e) { return toast(e.message, true); } }
  if (SC.state.ai) { scDraw(); const f = $('#scFile'); if (f) { f.value = ''; f.click(); } return; }
  scSay('I can read a photo of your room list and fill everything in. For that the AI has to be on. Your hotel is private, so only ' + (S.me.role === 'owner' ? 'you can turn it on: press the button, switch on “Use the AI features”, close that window and come back here.' : 'the owner can turn it on, in “Who can see my hotel”.'), { aiOff: S.me.role === 'owner' }); scDraw();
}

/* ---------- drawing ---------- */
function scItem(it, last, lastCard) {
  if (it.me) return `<div class="scme">${esc(it.me)}</div>`;
  if (it.card) {
    const on = it === lastCard && it.card === SC.card && !SC.q;
    return `<div class="sccard${on ? '' : ' old'}"><b>${on ? 'Here is what I will do:' : it.card.used ? 'You said yes to this' : 'Not saved'}</b><ul>${it.card.lines.filter(l => l.k !== 'same').map(l => `<li class="${l.k === 'remove' ? 'scwarn' : ''}">${esc(l.t)}</li>`).join('')}</ul>${it.card.lines.filter(l => l.k === 'same').map(l => `<div class="hint">${esc(l.t)}</div>`).join('')}${scProblems(it.card.problems)}`
      + (on ? `<div class="scbtns"><button type="button" class="btn green" data-sc="yes">Yes, do it</button><button type="button" class="btn" data-sc="fix">Change something</button><button type="button" class="btn" data-sc="no">No</button></div>` : '') + '</div>';
  }
  if (it.saved) return `<div class="scbot"><div class="scok">✓ Saved</div><ul>${it.saved.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${it.links.map(l => `<div class="hint">E-mail could not be sent. Give ${esc(l.email)} this link:</div><textarea class="sclink" rows="4" readonly aria-label="Sign-in link">${esc(l.link)}</textarea>`).join('')}${it.key === SC.saved ? '<button type="button" class="btn sm" data-sc="undo">↩ Undo</button>' : ''}</div>`;
  return `<div class="scbot${it.bad ? ' bad' : ''}">${esc(it.bot)}`
    + (it.steps ? `<ol class="scsteps">${it.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : '')
    + (it.ex ? `<div class="scex">${it.ex.map(x => `<button type="button" data-sc="ex" data-t="${esc(x)}">“${esc(x)}”</button>`).join('')}</div>` : '')
    + (it.photo ? '<div class="scbtns"><button type="button" class="btn blue" data-sc="photo">📷 Send a photo of your room list</button></div>' : '')
    + (it.aiOff && last ? '<div class="scbtns"><button type="button" class="btn blue" data-pv="open">Open “Who can see my hotel”</button></div>' : '')
    + (it.sa && typeof saItem === 'function' ? saItem(it, last) : '')   /* SET-UP AI HELPERS (setupai.js): price list / tax notice photo, website */
    + (it.note ? `<div class="hint">${esc(it.note)}</div>` : '') + scProblems(it.problems)
    + (it.q && it.q === SC.q && it.q.buttons.length ? `<div class="scbtns">${it.q.buttons.map((b, i) => `<button type="button" class="btn blue" data-sc="ans" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>` : '')
    + (it.consent && SC.photo && last ? '<div class="scbtns"><button type="button" class="btn blue" data-sc="send">Yes, send it</button><button type="button" class="btn" data-sc="nosend">No</button></div>' : '')
    + (it.ready && last ? (typeof sgChatEnd === 'function' && sgChatEnd()) /* set-up guide (setupguide.js): a private hotel that is not live gets no early Walk-In button */ || '<div class="scbtns"><button type="button" class="btn blue" data-sc="walkin">Walk-In</button><button type="button" class="btn blue" data-sc="newres">Create Reservation</button></div>' : '') + '</div>';
}
const scProblems = p => (p || []).map(x => `<div class="ainote">${esc(x)}</div>`).join('');
function scDraw() {
  const log = $('#scLog'); if (!log) return;
  const lastCard = [...SC.items].reverse().find(x => x.card);
  log.innerHTML = SC.items.map((it, i) => scItem(it, i === SC.items.length - 1, lastCard)).join('') + (SC.busy ? `<div class="scbot"><i>${esc(SC.doing || 'Working…')}</i></div>` : '');
  const p = $('#scPhoto'); if (p) p.innerHTML = (SC.state ? '<button type="button" class="btn sm" data-sc="photo">📷 Photo of a room list</button>' : '') + (!SC.visit && typeof saFoot === 'function' ? saFoot() : '');   // SET-UP AI HELPERS (setupai.js): "More ways" 
  const go = $('#scGo'); if (go) go.disabled = SC.busy;
  // a long answer is read from its top; a short one stays at the bottom
  const mine = log.querySelectorAll('.scme'), from = mine.length ? mine[mine.length - 1].offsetTop - 8 : 0;
  log.scrollTop = SC.busy ? log.scrollHeight : Math.min(from, log.scrollHeight - log.clientHeight);
  const card = !SC.busy && SC.card && !SC.q ? [...log.querySelectorAll('.sccard:not(.old)')].pop() : null;
  if (card) { const end = card.offsetTop + card.offsetHeight + 8 - log.clientHeight; if (end > log.scrollTop) log.scrollTop = end; }   // the Yes button is on screen
}
const scGrow = t => { t.style.height = 'auto'; t.style.height = Math.min(120, Math.max(44, t.scrollHeight + 2)) + 'px'; };

document.addEventListener('submit', e => { if (e.target && e.target.id === 'scForm') { e.preventDefault(); run(() => scSend(($('#scQ') || {}).value)); } });
document.addEventListener('input', e => { if (e.target && e.target.id === 'scQ') scGrow(e.target); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target && e.target.id === 'scQ' && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); run(() => scSend(e.target.value)); } });
document.addEventListener('change', e => { if (e.target && e.target.id === 'scFile' && e.target.files && e.target.files[0]) scPick(e.target.files[0]); });
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-sc]'); if (!el) return; e.preventDefault(); const a = el.dataset.sc;
  if (a === 'open') { SC.visit = null; return run(() => scOpen()); }
  if (a === 'visit') return scVisit(el.dataset.id);
  if (a === 'close') return scClose();
  if (a === 'ex') { const q = $('#scQ'); if (q) { q.value = el.dataset.t; scGrow(q); q.focus(); } return; }   // an example goes into the box to be changed, it is not sent
  if (a === 'ans') return run(() => scAnswer(+el.dataset.i));
  if (a === 'skip') return run(() => scSkip());
  if (a === 'yes') { SC.items.push({ me: 'Yes, do it' }); return run(() => scYes()); }
  if (a === 'no') { SC.items.push({ me: 'No' }); return run(() => scNo()); }
  if (a === 'fix') return scFix();
  if (a === 'undo') return run(() => scUndo());
  if (a === 'photo') return run(scPhotoAsk);
  if (a === 'send' || a === 'nosend') return run(() => scSendPhoto(a === 'send'));
  if (a === 'walkin' || a === 'newres') { scClose(); return openNew(a === 'walkin' ? 'walkin' : 'new'); }
});
(function () {
  const s = document.createElement('style');
  s.textContent = 'body:has(#scBox) #chFab,body:has(#scBox) #asFab,body:has(#scBox) #wnPop{display:none}'
    + '#modal .mbox.scbox{width:min(640px,100%);height:min(720px,90vh);height:min(720px,90dvh);display:flex;flex-direction:column;padding:0;overflow:hidden}'
    + '.scvt{display:flex;flex-direction:column;min-width:0}.scvt b{overflow-wrap:anywhere}.scvt small{font-size:13px;color:#6d6d72;line-height:1.35}.scx{flex:none}'
    + '.schead{display:flex;align-items:center;justify-content:space-between;padding:12px 12px 10px 20px;border-bottom:1px solid #e2e8f0;flex:none}.schead b{font-size:20px}.scx{border:0;background:#f2f2f7;width:40px;height:40px;border-radius:50%;font-size:16px;cursor:pointer;color:#3c3c43}'
    + '.sclog{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:14px 16px;display:flex;flex-direction:column;gap:10px;background:#f2f2f7;position:relative}.sclog>*{flex:none}'
    + '.scme{align-self:flex-end;max-width:85%;background:#007aff;color:#fff;padding:9px 14px;border-radius:18px 18px 4px 18px;white-space:pre-wrap;overflow-wrap:anywhere}'
    + '.scbot,.sccard{align-self:flex-start;max-width:92%;background:#fff;padding:11px 14px;border-radius:18px 18px 18px 4px;line-height:1.45;overflow-wrap:anywhere}.scbot.bad{background:#fff4d6;color:#5c4200}.scbot ul,.sccard ul{margin:6px 0;padding-left:20px}.scbot li,.sccard li{margin:3px 0}.scsteps{margin:6px 0;padding-left:22px}.scbot .hint,.sccard .hint{margin-top:6px}'
    + '.sccard{border:2px solid #007aff;width:92%}.sccard.old{border-color:#e2e8f0;color:#6d6d72}.scwarn{color:#b3261e;font-weight:600}.scok{color:#0c7a3d;font-weight:700}'
    + '.scex{display:flex;flex-direction:column;align-items:flex-start;gap:6px;margin-top:8px}.scex button{border:1px solid #c6d4ea;background:#f4f8ff;color:#0a4fa8;border-radius:12px;padding:8px 12px;min-height:40px;text-align:left;cursor:pointer;font:inherit;font-size:14.5px}'
    + '.scbtns{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.scbtns .btn{min-height:44px}.scbot>.btn{min-height:40px;margin-top:6px}.sclink{width:100%;font:12px Consolas,monospace}'
    + '.scform{display:flex;gap:8px;align-items:flex-end;padding:10px 12px 6px;flex:none}#modal .scform textarea{flex:1;min-width:0;height:44px;resize:none;border-radius:14px;padding:10px 12px;margin:0;font-size:16px;line-height:1.35}.scform .btn{min-height:44px;flex:none}'
    + '.scfoot{display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;padding:0 12px 12px;flex:none}.scfoot .btn{min-height:40px}'
    + '.scbig{display:flex;align-items:center;gap:14px;width:100%;text-align:left;border:0;border-radius:14px;background:#007aff;color:#fff;padding:14px 18px;margin:10px 0 8px;cursor:pointer;font:inherit}.scbig>span:first-child{font-size:30px}.scbig b{display:block;font-size:18px}.scbig small{display:block;font-size:14px;opacity:.95}.scbar{margin-bottom:10px}.scbar .btn{min-height:40px}'
    + '@media (max-width:820px){#modal .mbox.scbox{height:94vh;height:94dvh;max-height:94dvh;padding:8px 0 env(safe-area-inset-bottom)}.scbot,.sccard{max-width:100%}.sccard{width:100%}#modal .sccard .scbtns{gap:6px}#modal .sccard .scbtns .btn{flex:0 1 auto;width:auto;min-width:0;margin:0;padding:0 10px!important;font-size:14.5px!important}}';
  document.head.appendChild(s);
})();
