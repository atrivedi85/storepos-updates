// Hotel Desk: "private hotel" screens (owner, Dec 22 2026). The rules are all on the server (cloud/src); this file only shows them.
//   - The hotel's OWNER gets the "Your hotel is private" pop-up once (the OK is kept on the server).
//   - Setup > Who can see my hotel (owner only; NOT the older "Privacy and Data" page, which is about how long guest details are kept): let support in for 1 or 24 hours, stop it, see every visit, the AI and booking-site switches,
//     and the hotel's own e-mail account.
//   - While support is let in, everyone at the hotel sees a thin strip saying until when.
//   - The seller's Hotels page: "Private" badge, Open locked until the owner lets him in.
//   - "Setup help" until the hotel goes live: the owner's switch (pop-up, create screens, Home card, Who can see my hotel) and the seller's
//     "Set up rooms" button (the chat itself is setupchat.js; the rules are cloud/src/hotel-setupvisit.js).
// A hotel that is not private gets nothing new. Every server text goes through esc().
'use strict';
const PV = { h: null, at: 0, busy: false, data: null, info: null, masterAt: 0, creating: false, users: null };
const pvFrom = w => { const h = w && w.hotel; PV.h = h ? { id: h.id, private: !!h.private, support: h.support || null, ack: !!h.privacyAck, setupCard: !!h.setupCard, setup: h.setup || null } : null; PV.at = Date.now(); if (h) PV.creating = false; };
const pvPrivate = () => !!(S && S.me && PV.h && PV.h.private);
const pvOwner = () => pvPrivate() && S.me.role === 'owner' && !S.me.master;
const pvPending = () => pvOwner() && !PV.h.ack;
const pvOn = until => !!until && +new Date(until) > Date.now();
// "3:10 PM" today, "Dec 23, 3:10 PM" on another day. Inside a hotel the times are the hotel's clock, like the Home screen.
const pvTz = o => (S && S.tz ? { ...o, timeZone: S.tz } : o);
const pvTime = t => new Date(t).toLocaleTimeString('en-US', pvTz({ hour: 'numeric', minute: '2-digit' }));
const pvDay = (t, o) => new Date(t).toLocaleDateString('en-US', pvTz(o));
const pvWhen = t => { const o = { month: 'short', day: 'numeric' }, d = pvDay(t, o); return (d === pvDay(Date.now(), o) ? '' : d + ', ') + pvTime(t); };
const pvStamp = t => pvDay(t, { month: 'short', day: 'numeric' }) + ', ' + pvTime(t);
const pvPlain = e => e && e.offline ? 'No internet connection. Nothing was changed.' : (e && e.message) || 'That did not work. Try again.';

/* ---------- setup help until the hotel goes live ---------- */
// The words the owner agrees to, everywhere the same. `live`: the hotel is live, so it is for 30 days (and a booked room can only be refused).
const PV_SH_CANNOT = 'Support cannot see guests, reservations, payments, revenue or reports.';
const PV_SH_WORDS = 'Until you go live, support can help set up your rooms, room types, prices, taxes and address. ' + PV_SH_CANNOT + ' You can turn this off now or any time.';
const PV_SH_LIVE = 'For 30 days, support can help set up your rooms, room types, prices, taxes and address. ' + PV_SH_CANNOT + ' If a room has a guest or reservation, support is only told that it cannot be changed. You can turn this off any time.';
const pvShWords = s => s && s.live ? PV_SH_LIVE : PV_SH_WORDS;
const pvDate = t => pvDay(t, { month: 'long', day: 'numeric', year: 'numeric' });
const pvSwitchHtml = (id, checked, label) => `<label class="chk pvsw"><input type="checkbox" id="${id}" role="switch"${checked ? ' checked' : ''}>${label}</label>`;
// on "Set up your hotel" and the free trial form, BEFORE the hotel is made (app.js uses it too)
const pvShConsent = id => `<div class="pvshbox"><p>${PV_SH_WORDS}</p>${pvSwitchHtml(id, true, 'Let support help me set up')}</div>`;

/* ---------- the pop-up, once, for the owner ---------- */
const pvFacts = help => `<div class="card pvc"><b>He cannot see</b><ul><li>Your sales, payments, revenue and reports</li><li>Your guests and reservations</li><li>How full your hotel is</li></ul></div>
  <div class="card pvc"><b>He can see</b><ul><li>Your hotel's name, your name and your e-mail</li><li>How many logins you have, and if your account is on</li>${help ? '<li>While setup help is on: your rooms, room types, prices, taxes, address and phone. He can change them.</li>' : '<li>Not your rooms or prices: setup help is off</li>'}</ul></div>`;
const PV_LEAD = 'The owner of this software cannot open your hotel or see your numbers.';
const PV_HELP = 'Need help? You can let support in for a short time. It turns off by itself, and you see every visit.';
const PV_SERVERS = 'Your data is on servers the software company runs, like any online software.';
function pvShowAsk() {
  const s = PV.h.setup, sh = !!(s && s.isNew && !s.live), on = sh && s.on;   // a new hotel: setup help is on unless he switches it off here
  $('#modal').innerHTML = `<div class="mback pvback" id="pvAsk"><div class="mbox sm pvask" role="dialog" aria-modal="true" aria-labelledby="pvAskT" aria-describedby="pvAskL">
    <div class="mtitle" id="pvAskT">Your hotel is private</div><p class="pvlead" id="pvAskL"><b>${PV_LEAD}</b></p>${sh ? `<div class="card pvc pvshask"><b>Setup help</b><p>${PV_SH_WORDS}</p>${pvSwitchHtml('pv_sh_ack', on, 'Let support help me set up')}</div>` : ''}${pvFacts(on)}
    <p class="pvp">${PV_HELP}</p><p class="hint">${PV_SERVERS} You can read this again in Setup &rsaquo; Who can see my hotel.</p>
    <div class="err" id="pv_ackerr" role="alert"></div><div class="mfoot"><button type="button" class="btn blue" data-pv="ack" id="pvOk">OK, I understand</button></div></div></div>`;
  $('#pvOk').focus({ preventScroll: true });
}
async function pvAck() {
  const b = $('#pvOk'); if (!b || b.disabled) return; b.disabled = true;
  const box = $('#pv_sh_ack');
  try { const r = await api('/account/privacyAck', box ? { setupHelp: box.checked } : {}); PV.h.ack = true; if (r.setup) PV.h.setup = r.setup; $('#modal').innerHTML = ''; render(); }
  catch (e) { b.disabled = false; const x = $('#pv_ackerr'); if (x) x.textContent = pvPlain(e); }
}

/* ---------- the strip while support is let in ---------- */
function pvStrip() {
  if (!pvPrivate() || !PV.h.support || !pvOn(PV.h.support.until)) return '';
  return `<div class="pvstrip" role="status"><span>Support can open this hotel until <b>${esc(pvWhen(PV.h.support.until))}</b></span>${pvOwner() ? '<button type="button" class="pvstop" data-pv="stop">Stop</button>' : ''}</div>`;
}

/* ---------- Help > Let support in (owner asked, Jan 1 2027): the same switch as in "Who can see my hotel", where people look first ---------- */
// Only in a private hotel: support can open the other ones already. Never for support itself. Staff who are not the owner are told whom to ask.
function pvHelpBtn() {
  if (!pvPrivate() || S.me.master) return '';
  const s = PV.h.support, on = !!(s && pvOn(s.until)), own = pvOwner(), open = PV.helpOpen || (on && own);
  const box = !open ? '' : !own
    ? '<div class="card pvc pvhelpin"><p>Only the owner can let support in. Ask the owner to open <b>Help</b> and press <b>Let support in</b>.</p></div>'
    : `<div class="card pvc pvhelpin" role="status">${on
      ? `<p><b>Support can open your hotel until ${esc(pvWhen(s.until))}.</b> Tell the person who helps you that you did it.</p><div class="pvbtns"><button type="button" class="btn red" data-pv="stop">Stop now</button></div>`
      : '<p>While it is on, support can see everything in your hotel. It turns off by itself, and you can stop it any time.</p><div class="pvbtns"><button type="button" class="btn blue" data-pv="let" data-h="1">Let support in for 1 hour</button><button type="button" class="btn" data-pv="let" data-h="24">For 24 hours</button></div>'}</div>`;
  return `<button type="button" class="btn hlpbig" data-pv="helpin" aria-expanded="${open}">🛟 ${on ? 'Support is let in' : 'Let support in'}</button>${box}`;
}
// Draw the top of Help again after a change, if it is what the person is looking at.
const pvHelpDraw = () => { if ($('#asBox') && $('#asBox [data-pv=helpin]')) { ASK.start = true; asDraw(); ASK.start = false; } };

/* ---------- Setup > Who can see my hotel ---------- */
const PV_NAME = 'Who can see my hotel';
const pvSetupLink = () => pvOwner() ? `<a href="#" data-pv="open" data-tab="whosees">${PV_NAME}</a>` : omCan() ? `<a href="#" data-pv="mailwin">${OM_NAME}</a>` : '';
const pvPhoneBtn = () => pvOwner() ? '<button type="button" class="btn" data-pv="open">Who can see my hotel</button>' : '';
// One line per time support was let in; what happened afterwards is listed beside it. Other events (password changed, login added) get their own line.
function pvVisitRows(list) {
  const rows = []; let cur = null;
  for (const v of [...(list || [])].sort((a, b) => +new Date(a.at) - +new Date(b.at))) {
    if (v.kind === 'grant') { const h = v.hours || +((/(\d+)\s*hour/.exec(v.text || '') || [])[1] || 0); cur = { at: v.at, hours: h, what: [] }; rows.push(cur); if (!h && v.text) cur.what.push(v.text); continue; }
    if (cur && ['open', 'leave', 'revoke', 'expired'].includes(v.kind)) cur.what.push({ open: 'Opened ', leave: 'left ', revoke: 'you stopped it ', expired: 'turned off by itself ' }[v.kind] + pvWhen(v.at));
    else rows.push({ at: v.at, hours: 0, what: [v.text || v.kind] });
  }
  return rows.reverse().map(r => { const w = r.what.join(', ') || 'Not opened'; return { when: pvStamp(r.at), allowed: r.hours ? r.hours + (r.hours === 1 ? ' hour' : ' hours') : '', what: w.charAt(0).toUpperCase() + w.slice(1) }; });
}
// The setup help card in "Who can see my hotel"
function pvHelpCard(s) {
  if (!s) return '';
  const state = s.live ? '<span class="badge g">LIVE</span>' : '<span class="badge a">BEING SET UP</span>';
  const now = s.on ? `<p class="pvnow"><b>Setup help is on until ${s.live ? '' : 'you go live, at the latest '}${esc(pvDate(s.until))}.</b></p>` : '<p class="pvnow"><b>Setup help is off.</b> Support cannot set up your hotel.</p>';
  return `<div class="card pvc pvshcard">${state} <b class="pvh">Setup help</b><p>${pvShWords(s)}</p>${now}<div class="pvbtns">${s.on
    ? '<button type="button" class="btn red" data-pv="shOff">Turn off setup help</button>'
    : `<button type="button" class="btn" data-pv="shOn">${s.live ? 'Let support help for 30 days' : 'Yes, let support help'}</button>`}${s.live ? '' : '<button type="button" class="btn green" data-pv="golive">My hotel is ready, go live</button>'}</div>
    <p class="hint">${s.live ? 'Your hotel is live, so only you can switch this on again.' : 'Your hotel also goes live by itself at the first reservation or check-in, or 60 days after it was made.'} Every change support saves is in Change History and in the list below.</p></div>`;
}
function pvWindow() {
  const d = PV.data, i = PV.info, m = i.mail || {}, on = d.support && pvOn(d.support.until), rows = pvVisitRows(d.visits), help = !!(d.setup && d.setup.on);
  const sw = pvSwitchHtml;
  return `<div class="mback pvback" id="pvWin"><div class="mbox pvwin" role="dialog" aria-modal="true" aria-labelledby="pvWinT"><div class="mtitle" id="pvWinT">${PV_NAME}</div>
  <div class="card pvc"><span class="badge g">PRIVATE</span> <b class="pvh">Only people you add can open this hotel.</b><p class="hint">The owner of the software cannot turn this off.${help ? ' While setup help is on (below), support can also set up your rooms and prices without opening your hotel.' : ''}</p>
    <details class="pvmore"><summary>What can he see?</summary><p><b>${PV_LEAD}</b></p>${pvFacts(help)}<p>${PV_HELP}</p><p class="hint">${PV_SERVERS}</p></details></div>
  ${pvHelpCard(d.setup)}
  <div class="card pvc"><b>Let support in</b>${on
    ? `<p>Support can open this hotel until <b>${esc(pvWhen(d.support.until))}</b>. While it is on, support can see everything in your hotel.</p><div class="pvbtns"><button type="button" class="btn red" data-pv="stop">Stop now</button></div>`
    : '<p>Only if you need help. While it is on, support can see everything in your hotel.</p><div class="pvbtns"><button type="button" class="btn blue" data-pv="let" data-h="1">Let support in for 1 hour</button><button type="button" class="btn" data-pv="let" data-h="24">For 24 hours</button></div>'}</div>
  <div class="card pvc"><b>Support visits</b>${rows.length
    ? `<div class="pvtab" role="table"><div class="pvr pvrh" role="row"><span role="columnheader">When</span><span role="columnheader">You allowed</span><span role="columnheader">What happened</span></div>${rows.map(r => `<div class="pvr" role="row"><span role="cell">${esc(r.when)}</span><span role="cell" data-l="You allowed: ">${esc(r.allowed)}</span><span role="cell">${esc(r.what)}</span></div>`).join('')}</div>`
    : '<p class="hint">Nobody has been let in yet.</p>'}</div>
  <div class="card pvc"><b>AI features</b><p>AI Check-in, Ask Hotel Desk, suggested replies and voice notes. The AI runs on a computer that belongs to the software owner. What you ask it and the photos you give it are sent there.</p>${sw('pv_ai', i.ai, 'Use the AI features')}</div>
  <div class="card pvc"><b>Booking.com and Expedia</b><p>These bookings go through the software owner's Channex account, where he could see them.</p>${sw('pv_chx', i.channex, 'Allow Booking.com and Expedia')}</div>
  <div class="card pvc"><b>Your own e-mail</b><p>${m.set
    ? `E-mails with guests or money in them are sent from <b>${esc(m.user)}</b>.`
    : '<b>Not set up.</b> E-mails with guests or money in them (night report, confirmations, receipts) are <b>not sent</b> until you add your own e-mail here.'}</p>
    <div class="grid"><label class="c6">Gmail address<input id="pv_user" type="email" autocomplete="off" maxlength="120" value="${esc(m.user || '')}"></label><label class="c6">App password${m.set ? ' (saved; blank = keep)' : ''}<input id="pv_pass" type="password" autocomplete="new-password" maxlength="100"></label><label class="c12">Sender name<input id="pv_from" maxlength="60" value="${esc(m.fromName || '')}"></label></div>
    <p class="hint">Use a Gmail <b>app password</b> (myaccount.google.com/apppasswords), not your normal password.</p>
    <details class="pvmore"><summary>Not Gmail?</summary><div class="grid"><label class="c6">Mail server<input id="pv_host" maxlength="120" value="${esc(m.host || 'smtp.gmail.com')}"></label><label class="c6">Port<input id="pv_port" inputmode="numeric" maxlength="5" value="${esc(m.port || 465)}"></label></div></details>
    <div class="err" id="pv_mailmsg" role="alert"></div>
    <div class="pvbtns"><button type="button" class="btn green" data-pv="mailSave">Save e-mail</button>${m.set ? '<button type="button" class="btn" data-pv="mailTest">Send a test</button><button type="button" class="btn" data-pv="mailClear">Remove</button>' : ''}</div></div>
  <div class="err" id="pv_err" role="alert"></div><div class="mfoot"><button type="button" class="btn" data-act="closeModal">Close</button></div></div></div>`;
}
/* ---------- a hotel that is NOT private: its own e-mail address (Dec 29 2026). Only its owner or the master; rules in cloud/src/hotel-private.js ---------- */
const OM_NAME = 'Hotel e-mail address';
const omCan = () => !!(S && S.me && PV.h && !PV.h.private && (S.me.master || S.me.role === 'owner'));
function omWindow() {
  const m = (PV.info && PV.info.mail) || {};
  return `<div class="mback pvback" id="omWin"><div class="mbox pvwin" role="dialog" aria-modal="true" aria-labelledby="omWinT"><div class="mtitle" id="omWinT">${OM_NAME}</div>
  <div class="card pvc"><b>This hotel's own e-mail</b><p>${m.set
    ? `E-mails to guests from this hotel (confirmations, cancellations, receipts) are sent from <b>${esc(m.user)}</b>. Guests who reply reach that inbox.`
    : '<b>Not set up.</b> E-mails to guests are sent from the shared Hotel Desk account. Add this hotel\'s own Gmail here and guests see that address.'}</p>
    <div class="grid"><label class="c6">Gmail address<input id="pv_user" type="email" autocomplete="off" maxlength="120" value="${esc(m.user || '')}"></label><label class="c6">App password${m.set ? ' (saved; blank = keep)' : ''}<input id="pv_pass" type="password" autocomplete="new-password" maxlength="100"></label><label class="c12">Sender name (blank = the hotel's name)<input id="pv_from" maxlength="60" value="${esc(m.fromName || '')}"></label></div>
    <p class="hint">Use a Gmail <b>app password</b> (myaccount.google.com/apppasswords), not the normal password. If this account ever stops working, e-mails still go out through the shared account.</p>
    <details class="pvmore"><summary>Not Gmail?</summary><div class="grid"><label class="c6">Mail server<input id="pv_host" maxlength="120" value="${esc(m.host || 'smtp.gmail.com')}"></label><label class="c6">Port<input id="pv_port" inputmode="numeric" maxlength="5" value="${esc(m.port || 465)}"></label></div></details>
    <div class="err" id="pv_mailmsg" role="alert"></div>
    <div class="pvbtns"><button type="button" class="btn green" data-pv="mailSave">Save e-mail</button>${m.set ? '<button type="button" class="btn" data-pv="mailTest">Send a test</button><button type="button" class="btn" data-pv="mailClear">Remove</button>' : ''}</div></div>
  <div class="mfoot"><button type="button" class="btn" data-act="closeModal">Close</button></div></div></div>`;
}
async function omDraw() { PV.info = await api('/privacy/info'); $('#modal').innerHTML = omWindow(); }
const omOpen = () => run(omDraw);
async function pvDraw() {
  const [d, i] = await Promise.all([api('/account/privacy'), api('/privacy/info')]);
  PV.data = d; PV.info = i;
  if (PV.h) { PV.h.support = d.support || null; PV.h.setup = d.setup || null; PV.at = Date.now(); }
  const old = $('#pvWin'), top = old ? old.scrollTop : 0, btop = old ? old.firstElementChild.scrollTop : 0;
  $('#modal').innerHTML = pvWindow();
  const now = $('#pvWin'); now.scrollTop = top; now.firstElementChild.scrollTop = btop;
  if (!old) { const t = now.querySelector('summary, button'); if (t) t.focus({ preventScroll: true }); }
}
const pvOpen = () => run(async () => { $('#modal').innerHTML = ''; await pvDraw(); });
async function pvAct(a, el) {
  const err = (id, msg) => { const x = $(id); if (x) { x.textContent = msg; x.scrollIntoView({ block: 'nearest' }); } else toast(msg, true); };
  if (PV.busy) return; PV.busy = true; if (el) el.disabled = true;
  const mail = a.startsWith('mail');
  try {
    if (a === 'let') { const r = await api('/account/supportOpen', { hours: +el.dataset.h }); if (PV.h) PV.h.support = r.support; toast('Support is let in. You can stop it at any time.'); }
    else if (a === 'shOn' || a === 'shOff') { const r = await api('/account/setupHelp', { on: a === 'shOn' }); PV.h.setup = r.setup; toast(a === 'shOn' ? 'Support can help set up your hotel now.' : 'Setup help is off. Support cannot set up your hotel.'); }
    else if (a === 'golive') { if (!confirm('Go live now? Setup help closes: support can no longer set up your hotel.')) return; const r = await api('/account/goLive', {}); PV.h.setup = r.setup; toast('Your hotel is live. Setup help is closed.'); }
    else if (a === 'stop') { await api('/account/supportClose', {}); PV.h.support = null; toast('Stopped. Support cannot open your hotel now.'); }
    else if (a === 'mailSave') { await op('mailOwnSave', { host: $('#pv_host').value.trim(), port: +$('#pv_port').value, user: $('#pv_user').value.trim(), pass: $('#pv_pass').value, fromName: $('#pv_from').value.trim() }); toast('E-mail saved.'); }
    else if (a === 'mailTest') { err('#pv_mailmsg', 'Sending…'); const r = await op('mailOwnTest', {}); if (r && r.sent === false) throw new Error('The test e-mail could not be sent. ' + (r.error || 'Check the address and the app password.')); err('#pv_mailmsg', ''); toast(r && r.to ? 'Test e-mail sent to ' + r.to + '.' : 'Test e-mail sent.'); }
    else if (a === 'mailClear') { if (!confirm($('#omWin') ? 'Remove this e-mail account? E-mails to guests go through the shared Hotel Desk account again.' : 'Remove your e-mail account? E-mails with guests or money in them will not be sent.')) return; await op('mailOwnClear', {}); toast('E-mail account removed.'); }
    if ($('#pvWin')) await pvDraw(); else if ($('#omWin')) await omDraw();
    render(); pvHelpDraw();
  } catch (e) { err(mail ? '#pv_mailmsg' : $('#pv_err') ? '#pv_err' : '', pvPlain(e)); }
  finally { PV.busy = false; if (el) el.disabled = false; }
}
async function pvSwitch(box, name, done) {
  const on = box.checked; box.disabled = true;
  try { await op(name, { on }); toast(done(on)); await pvDraw(); }
  catch (e) { box.checked = !on; box.disabled = false; const x = $('#pv_err'); if (x) { x.textContent = pvPlain(e); x.scrollIntoView({ block: 'nearest' }); } }
}

/* ---------- the seller's side: a visit that is over, the Hotels page, Add a hotel ---------- */
// The seller is inside a private hotel and the server refused something: see whether the owner stopped the visit (or it ran out).
function pvApiError(path) {
  if (PV.busy || path.startsWith('/auth/') || path.startsWith('/master/') || !S || !S.me || !S.me.master || !pvPrivate()) return;
  pvCheckVisit();
}
async function pvCheckVisit() {
  if (PV.checking) return; PV.checking = true; const id = PV.h.id;
  try {
    let w = null, out = false; try { w = await api('/auth/whoami'); } catch (e) { if (e.status !== 401 && e.status !== 403) return; out = true; }
    if (!out && w.hotel && w.hotel.id === id) { pvFrom(w); return; }
    PV.h = null; S = null; MH = null; $('#modal').innerHTML = ''; ED = null; FO = null;
    if (out) await showLogin('Your visit to this hotel is over.'); else { await run(refresh); toast('Your visit is over. Only the owner can let you in.', true); }
  } finally { PV.checking = false; }
}
const pvLocked = h => !!(h.private && !pvOn(h.supportUntil));
const pvBadge = h => h.private ? '<br><span class="badge pvb">Private</span>' + (pvSetupBadge(h) ? '<br>' + pvSetupBadge(h) : '') : '';
const pvCardBadge = h => h.private ? '<span class="badge pvb">Private</span>' + pvSetupBadge(h) : '';
const pvOpenBtn = (h, cls) => pvLocked(h) ? `<button type="button" class="${cls} pvlock" disabled>Open</button>` : `<button class="${cls}" data-act="mOpen" data-id="${h.id}">Open</button>`;
const pvLeft = t => { const m = Math.max(1, Math.ceil((+new Date(t) - Date.now()) / 6e4)); return m < 60 ? m + ' min left' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min left'; };
// "Set up rooms": the set-up chat for a private hotel whose owner has setup help on (setupchat.js). It does not open the hotel.
const pvSetupOpen = h => h.status === 'active' && (h.setup === 'open' || h.setup === 'again');
const pvSetupBtn = (h, cls) => pvSetupOpen(h) ? `<button type="button" class="${cls} pvsetup" data-sc="visit" data-id="${h.id}">Set up rooms</button>` : '';
const pvSetupBadge = h => h.setup === 'open' ? '<span class="badge a pvsh">Being set up</span>' : h.setup === 'again' ? '<span class="badge a pvsh">Setup help on</span>' : '';
const pvSetupWhy = h => !h.private || h.status !== 'active' ? '' : pvSetupOpen(h) ? `Setup help is on until ${h.setup === 'open' ? 'the hotel goes live' : esc(pvDate(h.setupUntil))}: rooms, prices, taxes, address and phone only.`
  : h.setup === 'live' ? 'Live: setup help is closed.' : h.setupWait ? 'Its owner has not turned on setup help: he has to sign in and read the privacy window first.' : 'Its owner has not turned on setup help.';
const pvWhy = h => !h.private ? '' : (pvLocked(h) ? '<span class="hint pvwhy">Open is locked. Only the owner can let you in.</span>' : `<span class="hint pvwhy">The owner let you in until ${esc(pvWhen(h.supportUntil))} (${esc(pvLeft(h.supportUntil))}).</span>`) + (pvSetupWhy(h) ? `<span class="hint pvwhy">${pvSetupWhy(h)}</span>` : '');
const pvOwnerHasPrivate = email => !!email && !!(M && M.hotels.some(h => h.private && String(h.ownerEmail).toLowerCase() === String(email).toLowerCase()));
const pvBoxLine = (h, isNew) => isNew
  ? '<label class="c12 chk"><input type="checkbox" id="mh_own">This is my own hotel (I can open it)</label><p class="c12 hint" id="mh_ownhint">Leave it off for anyone else. Their hotel is private: you cannot open it or see its numbers. Until it goes live you can set up its rooms and prices, unless the owner switches that off. This cannot be changed later.</p>'
  : h.private ? '<p class="c12 hint pvnote"><b>This hotel is private.</b> You cannot open it or see its numbers. Only its owner can let you in. This cannot be changed.</p>' : '';
// called by api(): adds the checkbox of the Add a hotel window to what is sent
function pvOwnBody(path, body) { const b = path === '/master/hotelSave' && !body.id && !body.test ? $('#mh_own') : null; return b ? { ...body, own: b.checked } : body; }
// a new owner link that the server does not show to the seller (private hotel)
function pvNoLink(title, r, email) {
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle">${esc(title)}</div><p>${r.sent ? 'We e-mailed the link to <b>' + esc(email) + '</b>.' : '<b>' + esc(r.message || 'The e-mail could not be sent. Check E-mail settings and try again.') + '</b>'}</p>${r.message ? '' : '<p class="hint">This hotel is private, so the link is not shown to you.</p>'}<div class="mfoot"><button class="btn blue" data-act="closeModal">Done</button></div></div></div>`;
}

// an e-mail was not sent (private hotel without its own account): say so after the "saved" message
const pvMailOff = msg => setTimeout(() => toast(msg, true), 2700);

/* ---------- "Set up your hotel": a person the site admin switched Hotel Desk on for, with no hotel yet ---------- */
const PV_ZONES = [['America/New_York', 'Eastern'], ['America/Chicago', 'Central'], ['America/Denver', 'Mountain'], ['America/Phoenix', 'Arizona'], ['America/Los_Angeles', 'Pacific'], ['America/Anchorage', 'Alaska'], ['Pacific/Honolulu', 'Hawaii']];
const pvCreating = () => PV.creating;
function pvCreateScreen(who) {
  PV.creating = true; S = null; M = null; $('#modal').innerHTML = '';
  let mine = ''; try { mine = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* Eastern */ }
  const zones = PV_ZONES.some(z => z[0] === mine) || !mine ? PV_ZONES : [[mine, mine.replace(/_/g, ' ')], ...PV_ZONES];
  const first = String(who.name || '').trim().split(' ')[0];
  $('#app').innerHTML = `<form class="login pvcreate" id="pvNew"><h1>Set up your hotel</h1><p class="hint">Welcome${first ? ', ' + esc(first) : ''}. You can add one hotel. It takes a minute, and you can change everything later.</p><label>Hotel name<input id="pvn_name" maxlength="80" autocomplete="organization" required></label><label>How many rooms?<input id="pvn_rooms" type="number" min="1" max="300" inputmode="numeric" placeholder="for example 40"></label><label>Time zone<select id="pvn_tz">${zones.map(z => `<option value="${esc(z[0])}"${z[0] === mine ? ' selected' : ''}>${esc(z[1])}</option>`).join('')}</select></label>${pvShConsent('pvn_help')}<button class="btn blue" type="submit" id="pvn_go">Create my hotel</button><div class="err" id="pvn_err" role="alert"></div><p class="hint" style="margin-top:14px">Work at a hotel that already uses Hotel Desk? Ask your manager to add your e-mail (${esc(who.email || '')}) instead.</p><p class="hint"><a href="#" data-pv="signout" class="pvout">Sign out</a></p></form>`;
  $('#pvNew').onsubmit = async e => {
    e.preventDefault(); const go = $('#pvn_go'), err = $('#pvn_err'); if (go.disabled) return;
    const name = $('#pvn_name').value.trim(); if (!name) { err.textContent = 'Type the name of your hotel.'; return; }
    go.disabled = true; err.textContent = '';
    try { await api('/auth/own', { hotelName: name, rooms: $('#pvn_rooms').value, tz: $('#pvn_tz').value, setupHelp: $('#pvn_help').checked }); }
    catch (x) { go.disabled = false; err.textContent = pvPlain(x); return; }
    PV.creating = false; S = null; view.name = 'home'; view.setup = '';
    await run(refresh); if (typeof wnSeenNow === 'function' && S) wnSeenNow();   // a brand-new hotel has nothing "new" to read about
    if (typeof phSaveSession === 'function') phSaveSession();
  };
  $('#pvn_name').focus();
}
function pvSignOut() { PV.creating = false; setNoAutoSso(true); showLogin(); }

/* ---------- Home: an existing private hotel's owner is asked once ---------- */
function pvHelpAsk() {
  const s = PV.h && PV.h.setup;
  if (!pvOwner() || !PV.h.ack || !s || !s.ask) return '';
  return `<section class="card pvshq" aria-label="Setup help"><b>Want support to help set up your hotel?</b><p>${pvShWords(s)}</p><div class="pvbtns"><button type="button" class="btn blue" data-pv="askYes">Yes, let support help</button><button type="button" class="btn" data-pv="askNo">No thanks</button></div></section>`;
}
async function pvAnswer(on) {
  if (PV.busy) return; PV.busy = true;
  try { const r = await api('/account/setupHelp', { on }); PV.h.setup = r.setup; toast(on ? 'Thank you. Support can help set up your hotel.' : 'OK. Support cannot set up your hotel.'); render(); }
  catch (e) { toast(pvPlain(e), true); }
  PV.busy = false;
}
async function pvGoLive() {
  if (PV.busy || !confirm('Go live now? Setup help closes: support can no longer set up your hotel.')) return; PV.busy = true;
  try { const r = await api('/account/goLive', {}); PV.h.setup = r.setup; toast('Your hotel is live. Setup help is closed.'); render(); }
  catch (e) { toast(pvPlain(e), true); }
  PV.busy = false;
}
// the last line of the "Finish setting up" card while the hotel is being set up
function pvLiveLine() {
  const s = PV.h.setup; if (!s || s.live) return '';
  return `<div class="pvlive"><span class="hint">${s.on ? 'Support can help set up your rooms and prices until you go live.' : 'Setup help is off. Going live closes it for good.'}</span><button type="button" class="btn green" data-pv="cardLive">My hotel is ready, go live</button></div>`;
}

/* ---------- Home of a hotel its owner set up: "Finish setting up your hotel" ---------- */
// The ticks come from the hotel's real settings. SAMPLE = the three room types a blank hotel starts with (hotel-core.js).
const PV_SAMPLE = 'K:King:9000,QQ:Two Queens:9500,STE:Suite:12000';
function pvSteps() {
  if (!S || !PV.h || !PV.h.setupCard || S.me.role !== 'owner' || S.me.master) return '';
  pvLoadUsers();
  const c = S.config, types = (c.types || []).map(t => t.code + ':' + t.name + ':' + t.rate).join(','), rooms = (c.rooms || []).length;
  const steps = [
    ['property', !!(c.address && c.phone), 'Address and phone', 'Shown on receipts and confirmations'],
    ['types', types !== PV_SAMPLE, 'Room types and prices', types !== PV_SAMPLE ? (c.types || []).map(t => t.name).join(', ') : 'King, Two Queens, Suite: change them to yours'],
    ['rooms', rooms > 0, 'Rooms', rooms ? rooms + (rooms === 1 ? ' room' : ' rooms') + ': check the room numbers' : 'Add many at once, like 101 to 120'],
    ['taxes', (c.taxes || []).some(t => t.pct > 0), 'Taxes', (c.taxes || []).some(t => t.pct > 0) ? 'Shown on every folio' : 'They start at 0'],
    ['users', PV.users > 1, 'Logins for your staff', 'Managers, front desk, housekeeping']];
  return `<section class="card pvsteps" aria-label="Finish setting up your hotel"><div class="pvshead"><b>Finish setting up your hotel</b><button type="button" class="pvhelp" data-as="help" data-id="setupstart">❓ Help</button><button type="button" class="pvhide" data-pv="hide">Hide this</button></div>${typeof scBig === 'function' ? scBig() : ''}${steps.map(([tab, done, title, sub]) => `<div class="pvstep${done ? ' done' : ''}"><span class="pvtick" role="img" aria-label="${done ? 'Done' : 'Not done yet'}">${done ? '✓' : ''}</span><span class="pvswords"><b>${title}</b><span class="hint">${esc(sub)}</span></span><a href="#" class="pvhow" role="button" data-as="help" data-id="${{ property: 'property', types: 'roomtypes', rooms: 'rooms-add', taxes: 'taxes', users: 'logins' }[tab]}">How?</a><button type="button" class="btn sm${done ? '' : ' blue'}" data-act="setupGo" data-tab="${tab}">${done ? 'Change' : 'Open'}</button></div>`).join('')}${pvLiveLine()}</section>`;
}
// how many logins the hotel has, asked at most every few seconds while the card is on screen
function pvLoadUsers() {
  if (PV.usersFor === PV.h.id && Date.now() - PV.usersAt < 8000) return;
  if (PV.usersFor !== PV.h.id) PV.users = null;
  PV.usersFor = PV.h.id; PV.usersAt = Date.now(); const id = PV.h.id;
  api('/account/users').then(r => { const n = (r.users || []).length; if (PV.h && PV.h.id === id && n !== PV.users) { PV.users = n; render(); } }).catch(() => {});
}
async function pvHide() {
  try { await api('/account/setupHide', {}); PV.h.setupCard = false; render(); }
  catch (e) { toast(pvPlain(e), true); }
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-pv]'); if (!el) return; e.preventDefault(); const a = el.dataset.pv;
  if (a === 'ack') return pvAck();
  if (a === 'open') return pvOpen();
  if (a === 'helpin') { PV.helpOpen = !PV.helpOpen; return pvHelpDraw(); }
  if (a === 'mailwin') return omOpen();
  if (a === 'signout') return pvSignOut();
  if (a === 'hide') return pvHide();
  if (a === 'askYes' || a === 'askNo') return pvAnswer(a === 'askYes');
  if (a === 'cardLive') return pvGoLive();
  return pvAct(a, el);
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'pv_ai') pvSwitch(t, 'aiConsent', on => on ? 'The AI features are on.' : 'The AI features are off.');
  else if (t.id === 'pv_chx') pvSwitch(t, 'channexConsent', on => on ? 'Booking.com and Expedia are allowed.' : 'Booking.com and Expedia are not allowed.');
  else if (t.id === 'mh_owner') { const box = $('#mh_own'); if (!box) return; const lock = pvOwnerHasPrivate(t.value); box.disabled = lock; if (lock) box.checked = false; $('#mh_ownhint').textContent = lock ? 'This owner has a private hotel, so this one is private too.' : 'Leave it off for anyone else. Their hotel is private: you cannot open it or see its numbers. Until it goes live you can set up its rooms and prices, unless the owner switches that off. This cannot be changed later.'; }
});
// The pop-up must be answered (no Escape, no click beside it), and the keyboard stays inside the pop-up and the "Who can see my hotel" window.
window.addEventListener('keydown', e => {
  const box = $('#pvAsk') || $('#pvWin'); if (!box) return;
  if (e.key === 'Escape' && box.id === 'pvAsk') { e.preventDefault(); e.stopImmediatePropagation(); return; }
  if (e.key !== 'Tab' || $('#ask')) return;
  const list = [...box.querySelectorAll('button, input, select, summary, a[href]')].filter(x => !x.disabled && x.getClientRects().length); if (!list.length) return;
  const first = list[0], last = list[list.length - 1], cur = document.activeElement;
  if (!box.contains(cur) || (e.shiftKey && cur === first) || (!e.shiftKey && cur === last)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
}, true);

// Now and then: show the pop-up when it is due, keep the support strip true, and refresh the seller's Hotels page.
function pvTick() {
  if (!S) {
    if (typeof M !== 'undefined' && M && M.hotels.some(h => h.private) && !$('#modal').innerHTML.trim() && Date.now() - PV.masterAt > 20000) { PV.masterAt = Date.now(); masterLoad().catch(() => {}); }
    return;
  }
  if (!pvPrivate()) return;
  if (pvPending() && !RCODE && !$('#pvAsk') && !$('#modal').innerHTML.trim()) pvShowAsk();
  const s = PV.h.support;
  if (s && !pvOn(s.until)) { PV.h.support = null; if (S.me.master) pvCheckVisit(); else render(); return; }
  if (Date.now() - PV.at > 20000 && !(typeof offIsDown === 'function' && offIsDown()) && !document.hidden) pvPoll();
}
async function pvPoll() {
  PV.at = Date.now();
  if (S.me.master) return pvCheckVisit();
  try {
    const w = await api('/auth/whoami'); if (!S || !w.hotel || !PV.h || w.hotel.id !== PV.h.id) return;
    const was = pvStrip(); pvFrom(w); if (pvStrip() !== was) render();
  } catch (e) { /* the next request says what is wrong */ }
}
setInterval(pvTick, 500);
(function () {
  const s = document.createElement('style');
  s.textContent = 'body:has(.pvback) #chFab,body:has(.pvback) #asFab,body:has(.pvback) #wnPop{display:none}'
    + '#modal .mbox.pvask{width:min(540px,100%);max-width:540px}#modal .mbox.pvwin{width:min(640px,100%);max-width:640px}'
    + '.pvlead{font-size:17px;line-height:1.45;margin:6px 0 14px}.pvc{margin-bottom:10px;line-height:1.45}.pvc ul{margin:6px 0 0;padding-left:20px;line-height:1.55}.pvc p{margin:6px 0 10px}.pvp{line-height:1.45;margin:10px 0}.pvh{margin-left:6px}'
    + '.pvbtns{display:flex;gap:8px;flex-wrap:wrap}.pvbtns .btn{min-height:40px}.pvmore summary{cursor:pointer;min-height:40px;display:flex;align-items:center;gap:6px;color:#007aff;font-weight:600}.pvmore summary::before{content:"\\25B8"}.pvmore[open] summary::before{content:"\\25BE"}'
    + '#modal .pvmore .card{box-shadow:none;background:#f2f2f7}#modal .mfoot [data-pv=ack]{min-height:44px}'
    + '.pvtab{margin-top:8px}.pvr{display:grid;grid-template-columns:120px 90px 1fr;gap:10px;padding:10px 12px;border-bottom:1px solid #c6c6c8}.pvr:last-child{border-bottom:0}.pvrh{background:#f2f2f7;color:#6d6d72;font-size:13px;font-weight:600;padding:8px 12px}'
    + '.pvask .err:empty,.pvwin .err:empty,.pvcreate .err:empty{display:none}'
    + '@media (max-width:700px){#modal .mbox.pvask,#modal .mbox.pvwin{max-height:96vh;overflow-y:auto}.pvbtns .btn{flex:1 1 auto}'
    + '.pvr.pvrh{display:none}.pvr{display:block;padding:8px 0}.pvr span{display:block}.pvr span:empty{display:none}.pvr span[data-l]::before{content:attr(data-l);color:#6d6d72}}'
    + '.pvstrip{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;background:#fff4d6;border:1px solid #e8c46a;color:#5c4200;border-radius:10px;padding:4px 6px 4px 12px;margin-bottom:10px;font-size:14.5px;min-height:50px}'
    + '.pvstop{min-height:40px;min-width:72px;border:0;border-radius:8px;background:#d93a3a;color:#fff;font-weight:700;font-size:15px;cursor:pointer}'
    + '.badge.pvb{background:#0b1424;color:#fff}.badge.pvsh{white-space:nowrap}.grid .pvnote,#mh_ownhint{grid-column:1/-1;margin:0}.pvlock[disabled]{opacity:.4;cursor:not-allowed}.acts .pvwhy{flex-basis:100%}.mbtns .pvwhy{flex-basis:100%;grid-column:1/-1}';
  s.textContent += '.pvcreate .err{margin-top:8px}.pvout{display:inline-flex;align-items:center;min-height:40px}'
    + '.pvsteps{margin-bottom:14px;padding:12px 20px 4px}.pvshead{display:flex;justify-content:space-between;align-items:center;gap:10px}.pvshead b{font-size:19px}.pvhide{background:none;border:0;min-height:40px;padding:0 4px;text-decoration:underline;color:#5b6b85;cursor:pointer;font-size:14px}'
    + '.pvshq{margin-bottom:14px;padding:14px 20px 16px;border:2px solid #007aff;line-height:1.45}.pvshq b{font-size:19px}.pvshq p{margin:6px 0 12px}'
    + '.pvshbox{margin:12px 0 4px;background:#f4f8ff;border:1px solid #c6d4ea;border-radius:12px;padding:10px 12px;line-height:1.45;text-align:left}.pvshbox p{margin:0 0 6px;font-size:14.5px}.pvshask{border:2px solid #007aff}#modal .pvsw,.pvshbox .pvsw{display:flex;align-items:center;gap:10px;min-height:40px;font-weight:600}.pvshbox .pvsw input{width:20px;height:20px;flex:none;margin:0}.pvnow{margin:6px 0 10px}'
    + '.pvlive{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;border-top:1px solid #e2e8f0;padding:12px 0 8px}.pvlive .hint{flex:1;min-width:200px}.pvlive .btn{min-height:44px}@media (max-width:700px){.pvlive .btn{width:100%}.pvshq{padding:12px 12px 14px}.pvshq .btn{flex:1 1 100%;min-height:44px}}'
    + '.pvstep{display:flex;align-items:center;gap:12px;padding:9px 0;border-top:1px solid #e2e8f0}.pvtick{width:26px;height:26px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-weight:700;border:2px solid #c5d0e0}.pvstep.done .pvtick{background:#12a150;border-color:#12a150;color:#fff}.pvswords{flex:1;min-width:0;display:flex;flex-direction:column}.pvstep .btn{min-height:40px;min-width:76px;flex:none}'
    + '@media (max-width:700px){.pvsteps{padding:10px 12px 2px}.pvshead b{font-size:17px}}';
  document.head.appendChild(s);
})();
