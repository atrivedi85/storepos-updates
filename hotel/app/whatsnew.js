// Hotel Desk: "What's new" (owner, Dec 20 2026). The list below is kept in the code: to announce a change, add a new entry at the TOP of WN_LIST.
//   - After a refresh, a person who has not seen the newest entry yet gets a small dark box (bottom corner, never blocks the work, "Got it" closes it). Once per person.
//     Only on Home with nothing else open and nobody typing; it steps aside (hidden, not lost) when a window such as Ask / Help opens.
//   - The bell has a "What's new" button that opens the full list any time, and a small dot while there is an entry the person has not looked at.
//   - Not shown on the check-in kiosk. Housekeeping logins only get a one-line strip (the "hk" line of the newest entry), no box.
//   Kept per person in the browser (localStorage), always inside try/catch. Plain words only. Loaded after notify.js.
'use strict';
// id = date + a letter (a later id is newer). Newest first. "hk" = the one-line version for housekeepers (optional).
const WN_LIST = [
  { id: '20270101a', date: '2027-01-01', tag: 'Update 1 Jan', title: 'Let support in, right from Help', hk: 'New: the owner can let support in from Help. Nothing changes in your screen.',
    lines: ['Need help from support? Open Help and press "Let support in". It is for the owner of a private hotel.', 'Pick 1 hour or 24 hours. It turns off by itself, and "Stop now" ends it at once.', 'It is the same switch as in Hotel Configuration, "Who can see my hotel". Every visit is still listed there.'] },
  { id: '20261231a', date: '2026-12-31', tag: 'Update 31 Dec', title: 'A warning before a new hotel goes live, and managers can change the time zone', hk: 'New: a warning before a new hotel goes live. Nothing changes in your screen.',
    lines: ['A private hotel that is not live yet now asks before its first Walk-In or reservation: "This makes your hotel live".', 'Going live ends set-up help. Press "Not yet" to keep setting up, or "Yes, go live and continue".', 'A hotel that starts with ready-made rooms, prices and taxes now starts at 0%. Check each one in the set-up guide and press "Yes, these are right".', 'Managers can now change the hotel\u2019s time zone in step 2 of the guide, like the owner.', 'Nothing changes for hotels that are already running.'] },
  { id: '20261230g', date: '2026-12-30', tag: 'Update 30 Dec', title: 'A set-up guide for new hotels, from 0 to 100%', hk: 'New: a set-up guide for owners of new hotels. Nothing changes in your screen.',
    lines: ['New hotels get a card on Home: "Set up your hotel", with a percent and the next step.', 'Seven steps: address and phone, time zone and times, rooms, prices, taxes, ways to pay, final check. 100% means ready for the first guest.', 'Each step has a big button that does it the easy way, and a link to type it yourself.', 'The owner can now change the hotel\u2019s time zone in step 2, while no guest is checked in.', 'Hotels that are already running do not get the card. Find the guide any time under Help.'] },
  { id: '20261230a', date: '2026-12-30', tag: 'Update 30 Dec', title: 'Set up faster: a photo of your prices or taxes, your website, your old system', hk: 'New: the owner has more ways to set up the hotel. Nothing changes in your screen.',
    lines: ['In "Set it up by chat" there is a new button, "More ways".', 'Send a photo of your price list or your tax notice and it fills in the prices or the tax percents for you to check.', 'Type your web address and it copies your hotel name, address and phone. It never copies prices.', 'Import Data now explains how to get a file out of your old system, helps match the columns, and says what comes over and what does not.', 'Nothing is saved until you press "Yes, do it", and Undo puts it back.'] },
  { id: '20261229a', date: '2026-12-29', tag: 'Update 29 Dec', title: 'Each hotel can send from its own e-mail address', hk: 'New: guest e-mails can come from the hotel\u2019s own address. Nothing changes in your screen.',
    lines: ['Guest e-mails (confirmations, cancellations, receipts) can now come from the hotel\u2019s own Gmail address.', 'The owner sets it once: Hotel Configuration, then Hotel e-mail address.', 'Guests who reply reach the hotel\u2019s own inbox.', 'Nothing changes for the front desk.'] },
  { id: '20261227a', date: '2026-12-27', tag: 'Update 27 Dec', title: 'Check Out & Re-Check In moves the out of order back', hk: 'New: when a guest stays on, the out of order on that room moves back by itself. Nothing changes in your screen.',
    lines: ['A room that is out of order from the guest\u2019s check-out day no longer stops Check Out & Re-Check In.', 'The out of order moves back to start on the new check-out date. The card tells you before you press the button.', 'It is never removed. A room that is out of order today is still refused.', 'Extending a stay already worked this way.'] },
  { id: '20261224c', date: '2026-12-24', tag: 'Update 24 Dec (C)', title: 'Do the desk work by chat', hk: 'New: Ask Hotel Desk can now do more of the desk work. Nothing changes in your screen.',
    lines: ['Type or say it in Ask Hotel Desk: new reservations, walk-ins, changes, charges, prices, housekeeping and more.', 'Also where a room is sold: "105 OTA only", "stop all OTA sales". One sentence can hold two jobs.', 'You always see a card first. Nothing is saved until you press its button.', 'It never takes passwords or card numbers, and never deletes stays or payments.'] },
  { id: '20261224b', date: '2026-12-24', tag: 'Update 24 Dec (B)', title: 'New Online sales page: OTA, hotel website, walk-in', hk: 'New: the owner can now pick where each room is sold. Nothing changes in your screen.',
    lines: ['A new "Online" button at the top (owner and manager) for your OTAs and your hotel website.', 'For each room turn on or off: OTA, Hotel website, Walk-in.', 'The OTAs and your hotel website each have their own price, and each can be stopped for tonight.', 'The desk is asked before a walk-in goes into a room that is not for walk-ins.'] },
  { id: '20261224a', date: '2026-12-24', tag: 'Update 24 Dec', title: 'Set up your hotel by chat', hk: 'New: the owner can now set up rooms by chat. Nothing changes in your screen.',
    lines: ['Owners can now just say or type their rooms: "101 to 110 king, 111 to 120 two queens".', 'It also takes prices, address, phone, taxes and staff logins, one question at a time.', 'Nothing is saved until you press "Yes, do it", and Undo puts it back.', 'Find it in Setup on Rooms, Room Types and Taxes, or type a setup sentence in Ask Hotel Desk.'] },
  { id: '20261220c', date: '2026-12-20', tag: 'Update 20 Dec (C)', title: 'A "What\'s new" list', hk: 'New: the bell now has a "What\'s new" list.',
    lines: ['After an update you now see a short box telling you what changed.', 'Tap "Got it" and it goes away. It will not come back until the next update.', 'You can read every past update any time: tap the bell, then "What\'s new".', 'A small dot on the bell means there is something you have not read yet.'] },
  { id: '20261220b', date: '2026-12-20', tag: 'Update 20 Dec (B)', title: 'Phone messages, works without internet, housekeeping screen and more', hk: 'New: a simple housekeeping screen, and it still works when the internet drops.',
    lines: ['Phone messages: new booking, cancelled booking, guest message, room cleaned, guests still not checked in, and the night audit result. The owner also gets a 7 AM summary. Choose yours under Notifications.',
      'Keeps working when the internet drops: you can still see the room board, who is in the hotel, arrivals and departures. Room changes made offline are sent when the internet is back.',
      'Housekeeping screen: Dirty, Cleaning, Clean and Inspected with one tap, and a photo for damage in a room.',
      'Owners with more than one hotel get "All my hotels": today, yesterday and this month side by side. There is also a Hotel Desk widget for the Android phone home screen.',
      'Check-in kiosk for a tablet at the front desk: the guest finds the stay, scans the ID, signs and pays, and staff approve.'] },
  { id: '20261220a', date: '2026-12-20', tag: 'Update 20 Dec (A)', title: 'No tax on the early check-in fee, and saved rates stay as saved', hk: '',
    lines: ['The early check-in fee no longer gets tax added. Hotels that already had it taxed were fixed too.',
      'Opening a stay now shows the nightly price that was really saved, not today\'s standard price. A manager can still tap "Use the standard rate".',
      'A one-night stay made today and then made longer the same day is priced for its new length.'] },
  { id: '20261216a', date: '2026-12-16', tag: 'Update 16 Dec', title: 'Printouts, Departures and card fee on split payments', hk: '',
    lines: ['Every printout now says when it was printed and who printed it.',
      'Home screen: a new orange "Departures" part shows guests due out today.',
      '"Checked out today" now lists only today\'s check-outs.',
      'New "Print Guest Folio" link on the reservation screen.',
      'Split payments: the 3% card fee now works on the second card too.'] },
  { id: '20261215a', date: '2026-12-15', tag: 'Update 15 Dec', title: 'Grocery cash drawer, photos in chat, Ask Hotel Desk', hk: '',
    lines: ['New Grocery Cash Drawer: log the cash collected at the end of a shift. It never mixes with the hotel\'s money.',
      'Staff Chat asks "Save this photo to a guest\'s folio?" when someone sends a picture.',
      'Ask Hotel Desk can finish a payment from a short answer like "cash" or "80".',
      'Shift Reconciliation now shows Cash Collected, Cash Paid Out, Refunds and Net Cash.'] },
  { id: '20261213a', date: '2026-12-13', tag: 'Update 13 Dec', title: 'Re-check in, Room Sale Statistics and Reports', hk: '',
    lines: ['New "Check Out & Re-Check In" for a guest who stays on in a new stay. The deposit can move with them.',
      'New report: Room Sale Statistics, one line per room for the dates you pick.',
      'Final Transaction Closeout and Hotel Statistics now match the reports you used before.',
      'The Reports "Top 10" list now follows the reports your hotel opens most.'] },
];
const WN = { shown: '', bar: false };
const wnNewest = () => WN_LIST[0].id;
const wnWho = () => String((S && S.me && (S.me.email || S.me.name)) || '').toLowerCase().slice(0, 80);
const wnGet = k => { try { return localStorage.getItem(k + wnWho()) || ''; } catch (e) { return ''; } };   // '' = never
const wnPut = (k, v) => { try { localStorage.setItem(k + wnWho(), v); } catch (e) { /* nothing is kept: the box may come back after the next refresh */ } };
const wnUnseen = () => !!(S && S.me && wnWho() && wnGet('hd_wn_seen_') < wnNewest());   // the dot on the bell
const wnIsHk = () => !!(S && S.me && ['hk', 'hks'].includes(S.me.role));
const wnKiosk = () => { try { return (typeof kiOn === 'function' && kiOn()) || document.body.classList.contains('kiosk'); } catch (e) { return false; } };
const wnBellDot = () => { const b = document.querySelector('.nfbell'); if (b && typeof nfBell === 'function') b.outerHTML = nfBell(); };
function wnEntryHtml(e, first) {
  return `<div class="wnitem"><div class="wnhd"><b>${esc(e.title)}</b><span class="wndate">${esc(e.tag)} · ${esc(e.date)}</span></div><ul>${e.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></div>`;
}
// somebody is busy: a window is open (Ask / Help, a reservation, set-up chat, staff chat) or a box is being typed in
const wnBusy = () => { const m = document.getElementById('modal'), a = document.activeElement; return !!(m && m.innerHTML.trim()) || !!document.querySelector('#asBox, #scBox, .pvback') || !!document.querySelector('#chwin') && !document.body.classList.contains('chdock') || !!(a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)); };
const wnAway = () => wnBusy() || !!(typeof view !== 'undefined' && view && view.name && view.name !== 'home');   // the box belongs on Home
function wnClosePop() { const p = document.getElementById('wnPop'); if (p) p.remove(); const b = document.getElementById('wnBar'); if (b) b.remove(); }
function wnSeenNow() { wnPut('hd_wn_seen_', wnNewest()); wnPut('hd_wn_pop_', wnNewest()); wnBellDot(); }
// Called now and then: shows the box once, if this person has not been told about the newest entry.
function wnCheck() {
  try {
    if (!S || !S.me || !wnWho() || (typeof M !== 'undefined' && M)) return false;
    if (wnKiosk()) { wnClosePop(); return false; }
    const open = document.getElementById('wnPop'); if (open) open.hidden = wnAway();   // shown already: out of the way while the person does something else
    if (typeof pvPending === 'function' && pvPending()) return false;   // the privacy pop-up comes first (privacy.js)
    if (WN.shown === wnWho() + wnNewest() || wnGet('hd_wn_pop_') >= wnNewest()) return false;
    if (wnIsHk() ? wnBusy() : wnAway()) return false;   // another window is open, or not on Home: try again a little later
    const last = wnGet('hd_wn_pop_');
    if (wnIsHk()) {
      const e = WN_LIST[0]; WN.shown = wnWho() + wnNewest(); wnPut('hd_wn_pop_', wnNewest()); wnPut('hd_wn_seen_', wnNewest());
      if (!e.hk) return false;
      document.body.insertAdjacentHTML('beforeend', `<div id="wnBar" class="wnbar" role="status"><span>${esc(e.hk)}</span><button type="button" class="wnx" data-wn="close" aria-label="Close">✕</button></div>`);
      setTimeout(() => { const b = document.getElementById('wnBar'); if (b) b.remove(); }, 12000); return true;
    }
    const fresh = last ? WN_LIST.filter(e => e.id > last).slice(0, 3) : [WN_LIST[0]];
    WN.shown = wnWho() + wnNewest(); wnPut('hd_wn_pop_', wnNewest());   // once: a refresh does not bring it back
    document.body.insertAdjacentHTML('beforeend', `<div id="wnPop" class="wnpop" role="dialog" aria-label="What's new"><div class="wnbx"><div class="wnttl"><span>✨ What's new in Hotel Desk</span><button type="button" class="wnx" data-wn="close" aria-label="Close">✕</button></div><div class="wnbody">${fresh.map(wnEntryHtml).join('')}</div><div class="wnft"><button type="button" class="wnbtn" data-wn="all">See all updates</button><button type="button" class="wnbtn pri" data-wn="got">Got it</button></div></div></div>`);
    return true;
  } catch (e) { return false; }
}
function wnOpenAll() {
  wnClosePop(); wnSeenNow();
  $('#modal').innerHTML = `<div class="mback wnback" id="wnAll"><div class="mbox wnlist" role="dialog" aria-label="What's new"><div class="mtitle">What's new in Hotel Desk</div><div class="wnscroll">${WN_LIST.map(wnEntryHtml).join('')}</div><div class="mfoot"><button type="button" class="wnbtn pri" data-act="closeModal">Close</button></div></div></div>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-wn]'); if (!b) return; e.preventDefault(); const a = b.dataset.wn;
  if (a === 'got') { wnSeenNow(); wnClosePop(); } else if (a === 'close') { wnClosePop(); } else if (a === 'all' || a === 'open') wnOpenAll();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('wnPop')) wnClosePop(); });
(function () {
  const s = document.createElement('style');
  s.textContent = 'body:has(#wnPop:not([hidden])) #chFab,body:has(#wnPop:not([hidden])) #asFab,body:has(#wnBar) #chFab,body:has(#wnBar) #asFab,body:has(#wnAll) #chFab,body:has(#wnAll) #asFab{display:none}.wnpop{position:fixed;right:16px;bottom:16px;z-index:60;width:min(380px,calc(100vw - 24px));animation:dlgIn .18s ease-out}.wnbx{background:#13233d;color:#e8eef8;border:1px solid #2c3a4f;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.5);padding:14px 16px}'
    + 'body:has(#modal > *) .wnpop,body:has(#modal > *) .wnbar,body:has(#scBox) .wnbar,body:not(.chdock):has(#chwin) .wnpop,body:not(.chdock):has(#chwin) .wnbar,body:has(input:focus, textarea:focus, select:focus) .wnpop{display:none}.wnpop[hidden]{display:none}'
    + '.wnttl{display:flex;justify-content:space-between;align-items:center;font-weight:800;font-size:16px;margin-bottom:8px}.wnx{background:none;border:0;color:#9fb0c9;font-size:18px;cursor:pointer;min-width:36px;min-height:36px;border-radius:8px}.wnx:hover{background:rgba(255,255,255,.1);color:#fff}'
    + '.wnbody{max-height:46vh;overflow-y:auto;padding-right:4px}.wnitem{margin:0 0 10px}.wnitem+.wnitem{border-top:1px solid #2c3a4f;padding-top:10px}.wnhd{display:flex;flex-direction:column;gap:2px}.wnhd b{font-size:15px;color:#fff}.wndate{font-size:12px;color:#8fa3c2}'
    + '.wnitem ul{margin:6px 0 0;padding-left:18px;font-size:14px;line-height:1.4}.wnitem li{margin:3px 0}.wnft{display:flex;gap:8px;justify-content:flex-end;margin-top:10px;flex-wrap:wrap}'
    + '.wnbtn{background:#1c3152;color:#e8eef8;border:1px solid #2c3a4f;border-radius:8px;padding:8px 14px;min-height:40px;font-size:14px;cursor:pointer}.wnbtn:hover{background:#243c63}.wnbtn.pri{background:#2f7de1;border-color:#2f7de1;color:#fff;font-weight:700}.wnbtn.pri:hover{background:#2a6fcb}'
    + '.wnbar{position:fixed;left:8px;right:8px;bottom:8px;z-index:60;background:#13233d;color:#e8eef8;border:1px solid #2c3a4f;border-radius:12px;padding:6px 6px 6px 14px;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:14px}'
    + '#modal .mbox.wnlist{background:#13233d;color:#e8eef8;border:1px solid #2c3a4f}#modal .wnlist .mtitle{color:#fff}.wnlist .wnscroll{max-height:calc(100vh - 220px);overflow-y:auto;padding-right:4px}#modal .wnlist .mfoot{background:#13233d}'
    + '.nfbell .wndot{position:absolute;top:6px;left:8px;width:10px;height:10px;border-radius:50%;background:#4aa3ff;border:2px solid #0b1424}.nffoot .btn[data-wn]{margin-left:6px}'
    + '@media (max-width:700px){.wnpop{right:8px;left:8px;bottom:8px;width:auto}.wnbody{max-height:40vh}}@media (prefers-reduced-motion:reduce){.wnpop{animation:none}}';
  document.head.appendChild(s);
})();
// Looked at often (it is cheap), so the box is there as soon as Home is free, not a few seconds later just as the person is about to tap something.
if (!window.__noWnTimer) setInterval(wnCheck, 200);
