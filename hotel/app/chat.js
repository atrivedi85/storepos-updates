// Hotel Desk: Staff Chat (owner, Dec 5 2026). Server side: cloud/src/hotel-chat.js. Styles: chat.css.
// One group chat per hotel. It opens from the chat button in the top bar (full screen on a phone, a side panel on a computer).
// Messages, photos and to-dos are deleted after 60 days by the server. Buttons here use data-ch="..." (the main click handler never sees them).
'use strict';
const CH = { open: false, msgs: [], todos: [], reads: [], since: 0, myLast: 0, firstUnread: 0, more: false, reply: null, todo: false, pend: null, timer: 0, busy: false, lastCount: -1, keepDays: 60, reacts: ['👍', '❤️', '😂', '😮', '🙏', '✅'], todoOpen: false, sheet: null, stick: true };
const CH_IC = {
  chat: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 20.5l1.7-5.3A8.4 8.4 0 1 1 21 11.5Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  send: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M3.4 20.4 21 12 3.4 3.6l-.1 6.6L15 12 3.3 13.8z"/></svg>',
  cam: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13.2" r="3.6"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6l-1 6 3.5 3.5h-11L10 10z"/><path d="M12 13.5V21"/></svg>',
  down: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  tick1: '<svg class="chtick" viewBox="0 0 16 11" width="16" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l3 3 6-7"/></svg>',
  tick2: '<svg class="chtick" viewBox="0 0 18 11" width="18" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1 6l3 3 6-7"/><path d="M8 8l1 1 6-7"/></svg>',
  dl: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
  reply: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h10a5.5 5.5 0 0 1 0 11H8"/><path d="M8 5L4 9l4 4"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>'
};
// On a computer the chat sits beside Hotel Desk (the screens get narrower) so staff can keep working while it is open; on a phone it covers the screen.
const chDocked = () => window.innerWidth >= 1100;
const chDockSync = () => document.body.classList.toggle('chdock', CH.open && chDocked());
window.addEventListener('resize', chDockSync);
const chCounts = () => (S && S.chat) || { unread: 0, todo: 0 };
const chBadge = n => n > 99 ? '99+' : String(n);
const chLs = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* private mode */ } return null; };
// The chat button for the top bar (every login has it, housekeeping too).
function chBtn() {
  if (!S || !S.me) return ''; const n = chCounts().unread;
  return `<button type="button" class="chbtn" data-ch="open" aria-label="Staff Chat${n ? ', ' + n + ' new' : ''}" title="Staff Chat">${CH_IC.chat}${n ? `<span class="chbadge">${chBadge(n)}</span>` : ''}</button>`;
}
// The round button at the bottom right of every screen (owner, Dec 5: Staff Chat sits there instead of Ask Hotel Desk, which stays on Home and in Run).
function chFabSync() {
  let b = $('#chFab'); const on = !!(S && S.me) && !(typeof M !== 'undefined' && M) && !CH.open, n = on ? chCounts().unread : 0, sig = on + '|' + n; if (!b && !on) return;
  if (!b) { document.body.insertAdjacentHTML('beforeend', '<button type="button" id="chFab" class="asfab chfab" data-ch="open"></button>'); b = $('#chFab'); }
  if (b.dataset.sig !== sig) { b.dataset.sig = sig; b.style.display = on ? '' : 'none'; b.setAttribute('aria-label', 'Staff Chat' + (n ? ', ' + n + ' new' : '')); b.innerHTML = CH_IC.chat + '<span>Staff Chat</span>' + (n ? `<i class="chbadge">${chBadge(n)}</i>` : ''); }
}
setInterval(chFabSync, 1000);
function chPaintBtn() { chFabSync(); document.querySelectorAll('.chbtn').forEach(b => { b.outerHTML = chBtn(); }); const t = document.querySelector('.phtile [data-chsub], [data-chsub]'); if (t) t.textContent = chTileSub(); }
const chTileSub = () => { const c = chCounts(); return c.unread ? c.unread + ' new' : c.todo ? c.todo + ' to do' : 'team messages'; };

/* ---------- small helpers ---------- */
const chDayKey = at => { const d = new Date(at); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
function chDayName(at) {
  const d = new Date(at), t = new Date(), y = new Date(Date.now() - 864e5);
  if (chDayKey(d) === chDayKey(t)) return 'Today'; if (chDayKey(d) === chDayKey(y)) return 'Yesterday';
  return d.toLocaleDateString('en-US', Date.now() - at < 6 * 864e5 ? { weekday: 'long' } : { weekday: 'short', month: 'short', day: 'numeric' });
}
const chTime = at => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const CH_COLORS = ['#c2410c', '#0f766e', '#7c3aed', '#be185d', '#1d4ed8', '#15803d', '#b45309', '#0e7490', '#9d174d', '#4338ca'];
const chColor = name => { let h = 0; for (const c of String(name || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return CH_COLORS[h % CH_COLORS.length]; };
const chInitials = name => { const p = String(name || '?').trim().split(/[\s@.]+/).filter(Boolean); return ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toUpperCase(); };
const CH_ROLE = { owner: 'Owner', manager: 'Manager', desk: 'Front desk', night: 'Night audit', hk: 'Housekeeping', hks: 'Housekeeping' };
const chIsHk = () => ['hk', 'hks'].includes(S.me.role);
// The words of a message: safe text, line breaks, and room numbers that exist become links (they open the guest who is in that room).
function chText(t) {
  const rooms = new Set((S.config.rooms || []).map(r => String(r.no).toLowerCase()));
  return esc(t).replace(/(^|[^\w$.#\/:-])(\d{2,4}[a-z]?)(?![\w%]|[.:\/-]\d)/gi, (m, pre, no) => rooms.has(no.toLowerCase()) && !chIsHk() ? `${pre}<a href="#" class="chroom" data-ch="room" data-no="${esc(no)}">${no}</a>` : m).replace(/\n/g, '<br>');
}
const chNearBottom = () => { const l = $('#chList'); return !l || l.scrollHeight - l.scrollTop - l.clientHeight < 90; };
const chToBottom = smooth => { const l = $('#chList'); if (l) l.scrollTo({ top: l.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }); };
function chBeep() {
  try { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const a = CH.ac || (CH.ac = new C()), t = a.currentTime;
    [[880, 0], [1175, .11]].forEach(([f, d]) => { const o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(.16, t + d + .015); g.gain.exponentialRampToValueAtTime(.001, t + d + .22); o.connect(g).connect(a.destination); o.start(t + d); o.stop(t + d + .25); });
  } catch (e) { /* no sound is fine */ }
}

/* ---------- drawing ---------- */
function chTicks(m) {
  if (!m.mine) return ''; const all = CH.reads.length, seen = CH.reads.filter(r => r.last >= m.id).length;
  const names = CH.reads.filter(r => r.last >= m.id).map(r => r.name).join(', ');
  return `<span class="chticks${all && seen === all ? ' all' : ''}" title="${seen ? 'Seen by ' + esc(names) : 'Sent'}">${seen ? CH_IC.tick2 : CH_IC.tick1}</span>`;
}
function chBubble(m, prev) {
  const joined = prev && !prev.del && !m.del && prev.name === m.name && prev.mine === m.mine && m.at - prev.at < 5 * 60000 && chDayKey(prev.at) === chDayKey(m.at);
  if (m.del) return `<div class="chrow${m.mine ? ' me' : ''}${joined ? ' joined' : ''}" data-id="${m.id}"><div class="chbub gone"><span>🚫 ${m.mine ? 'You deleted this message' : 'This message was deleted'}</span><span class="chmeta">${chTime(m.at)}</span></div></div>`;
  const who = !m.mine && !joined ? `<div class="chwho" style="color:${chColor(m.name)}">${esc(m.name)}${CH_ROLE[m.role] ? `<i>${CH_ROLE[m.role]}</i>` : ''}</div>` : '';
  const rep = m.reply ? (m.reply.gone ? '<div class="chquote gone">Deleted message</div>' : `<div class="chquote" data-ch="jump" data-id="${m.reply.id}" style="border-color:${chColor(m.reply.name)}"><b style="color:${chColor(m.reply.name)}">${esc(m.reply.name)}</b><span>${m.reply.pic ? '📷 ' : ''}${esc(m.reply.text || (m.reply.pic ? 'Photo' : ''))}</span></div>`) : '';
  const ratio = m.pic ? Math.max(.5, Math.min(1.9, (m.pic.w || 4) / (m.pic.h || 3))) : 0;
  const pic = m.pic ? `<button type="button" class="chpic" data-ch="photo" data-id="${m.id}" style="aspect-ratio:${ratio.toFixed(3)};width:${Math.round(Math.min(300, 230 * Math.sqrt(ratio)))}px" aria-label="Open the photo"><img src="${m.pic.thumb}" alt="Photo from ${esc(m.name)}" loading="lazy"></button>` : '';
  const todo = m.todo ? (m.done ? `<div class="chtodo done">${CH_IC.check}<span>Done by ${esc(m.done.by)} · ${chTime(m.done.at)}</span></div>` : `<div class="chtodo"><span class="chtodotag">${CH_IC.pin} To do</span><button type="button" class="chdone" data-ch="done" data-id="${m.id}">${CH_IC.check} Done</button></div>`) : '';
  const react = m.react ? `<div class="chreacts">${Object.keys(m.react).map(e => `<button type="button" class="chreact${m.react[e].some(p => p.mine) ? ' mine' : ''}" data-ch="react" data-id="${m.id}" data-e="${e}" title="${esc(m.react[e].map(p => p.name).join(', '))}">${e}${m.react[e].length > 1 ? `<b>${m.react[e].length}</b>` : ''}</button>`).join('')}</div>` : '';
  const av = !m.mine ? (joined ? '<span class="chav sp"></span>' : `<span class="chav" style="background:${chColor(m.name)}">${esc(chInitials(m.name))}</span>`) : '';
  return `<div class="chrow${m.mine ? ' me' : ''}${joined ? ' joined' : ''}${m.todo && !m.done ? ' istodo' : ''}" data-id="${m.id}">${av}<div class="chbub${m.pic ? ' haspic' : ''}${m.pic && !m.text ? ' piconly' : ''}" data-ch="menu" data-id="${m.id}" tabindex="0">${who}${rep}${pic}${m.text ? `<div class="chtxt">${chText(m.text)}</div>` : ''}${typeof gpChatBtn === 'function' ? gpChatBtn(m) : ''}${todo}<span class="chmeta">${chTime(m.at)}${chTicks(m)}</span>${react}</div>${m.hint ? (m.hint.done ? `<div class="chhint done"><span>✨ Suggestion</span>${m.hint.done.what === 'no' ? ((m.hint.hk || m.hint.wo) ? 'Dismissed' : 'Not charged') : 'Done'} · ${esc(m.hint.done.by)}</div>` : `<button type="button" class="chhint" data-ch="hint" data-id="${m.id}"><span>✨ Suggestion</span>${esc(m.hint.label)}</button>`) : ''}</div>`;
}
function chListHtml() {
  if (!CH.msgs.length) return `<div class="chempty"><div class="chemptyic">${CH_IC.chat}</div><b>Start the conversation</b><p>Leave a note for the next shift, share a photo, or pin a to-do so it is not forgotten.</p></div>`;
  let h = CH.more ? '<div class="chmore"><button type="button" data-ch="older">Load earlier messages</button></div>' : `<div class="chnote">${CH_IC.lock}<span>Only your hotel's team can see this chat. Messages and photos are deleted after ${CH.keepDays} days.</span></div>`, day = '', prev = null;
  for (const m of CH.msgs) {
    const k = chDayKey(m.at); if (k !== day) { day = k; h += `<div class="chday"><span>${chDayName(m.at)}</span></div>`; prev = null; }
    if (CH.firstUnread && m.id === CH.firstUnread) { h += '<div class="chunread" id="chUnread"><span>New messages</span></div>'; prev = null; }
    h += chBubble(m, prev); prev = m;
  }
  return h;
}
function chTodoBar() {
  const t = CH.todos; if (!t.length) return '';
  if (!CH.todoOpen) return `<button type="button" class="chpinbar" data-ch="todos">${CH_IC.pin}<span><b>${t.length} to do</b> ${esc(t[t.length - 1].text || 'Photo')}</span>${CH_IC.down}</button>`;
  return `<div class="chpinlist"><button type="button" class="chpinbar open" data-ch="todos">${CH_IC.pin}<span><b>${t.length} to do</b></span>${CH_IC.down}</button>${t.map(m => `<div class="chpinitem"><div data-ch="jump" data-id="${m.id}"><b>${esc(m.name)}</b> · ${chDayName(m.at)} ${chTime(m.at)}<p>${m.pic ? '📷 ' : ''}${esc(m.text || 'Photo')}</p></div><button type="button" class="chdone" data-ch="done" data-id="${m.id}">${CH_IC.check} Done</button></div>`).join('')}</div>`;
}
function chBanner() {
  // one small offer at a time: the fingerprint lock (inside the phone app), then pop-up notifications (in a browser)
  try {
    if (typeof phApp === 'function' && phApp() && phCall('biometricStatus') === 'ok' && !phLockOn() && !chLs('chLockAsked')) return `<div class="chbanner"><span>🔒 <b>Lock Hotel Desk</b> with your fingerprint or face, so nobody else can open it on this phone.</span><button type="button" data-ch="lockOn">Turn on</button><button type="button" class="q" data-ch="lockNo">Not now</button></div>`;
    if ('Notification' in window && Notification.permission === 'default' && !(typeof phApp === 'function' && phApp()) && !chLs('chNotifAsked')) return `<div class="chbanner"><span>🔔 <b>Get notified</b> when someone writes, even when Hotel Desk is closed.</span><button type="button" data-ch="notifOn">Turn on</button><button type="button" class="q" data-ch="notifNo">Not now</button></div>`;
  } catch (e) { /* no offer */ }
  return '';
}
function chComposer() {
  const r = CH.reply;
  return `${r ? `<div class="chreplying" style="border-color:${chColor(r.name)}"><div><b style="color:${chColor(r.name)}">${esc(r.mine ? 'You' : r.name)}</b><span>${r.pic ? '📷 ' : ''}${esc((r.text || (r.pic ? 'Photo' : '')).slice(0, 140))}</span></div><button type="button" data-ch="replyX" aria-label="Cancel the reply">${CH_IC.close}</button></div>` : ''}
  <div class="chcomp"><button type="button" class="chtool" data-ch="pick" aria-label="Send a photo" title="Send a photo">${CH_IC.cam}</button>
    <div class="chbox"><textarea id="chIn" rows="1" maxlength="2000" placeholder="Message" aria-label="Message"></textarea><button type="button" class="chtool pinb${CH.todo ? ' on' : ''}" data-ch="todoMode" aria-pressed="${CH.todo}" aria-label="Send as a to-do" title="Send as a to-do: it stays pinned until someone taps Done">${CH_IC.pin}</button></div>
    ${typeof voiceOk === 'function' && voiceOk() ? `<button type="button" class="chtool micbtn chmic" data-mic="chIn" aria-label="Talk instead of typing" title="Talk instead of typing">${CH_IC.mic}</button>` : ''}<button type="button" class="chsend" data-ch="send" aria-label="Send">${CH_IC.send}</button></div>
  ${CH.todo ? '<div class="chtodohint">📌 This will be pinned as a <b>to-do</b> until someone taps Done.</div>' : ''}<input type="file" id="chFile" accept="image/*" hidden>`;
}
function chHtml() {
  const members = new Set(CH.reads.map(r => r.name)); members.add(S.me.name);
  return `<div class="chwin" id="chwin" role="dialog" aria-label="Staff Chat"><div class="chhead"><button type="button" class="chhb" data-ch="close" aria-label="Close the chat">${CH_IC.back}</button>
    <span class="chlogo">${esc(chInitials(S.config.name))}</span><div class="chtitle"><b>Staff Chat</b><span>${esc(S.config.name)}${members.size > 1 ? ' · ' + members.size + ' people' : ''}</span></div>
    ${typeof clBtn === 'function' ? clBtn() : ''}<button type="button" class="chhb x" data-ch="close" aria-label="Close the chat">${CH_IC.close}</button></div>
    <div id="chTodoBar">${chTodoBar()}</div><div id="chBanner">${chBanner()}</div>
    <div class="chlist" id="chList">${CH.loading ? '<div class="chloading"><i></i><i></i><i></i></div>' : chListHtml()}</div>
    <button type="button" class="chjump" id="chJump" data-ch="bottom" hidden aria-label="Go to the newest message">${CH_IC.down}<span class="chbadge" id="chJumpN" hidden></span></button>
    <div class="chfoot" id="chFoot">${chComposer()}</div><div id="chOver"></div></div>`;
}
function chPaintList(keep) {
  const l = $('#chList'); if (!l) return; const stick = keep === 'bottom' || (keep !== 'top' && chNearBottom()), h0 = l.scrollHeight, t0 = l.scrollTop;
  l.innerHTML = chListHtml(); if (stick) l.scrollTop = l.scrollHeight; else if (keep === 'top') l.scrollTop = l.scrollHeight - h0 + t0; else l.scrollTop = t0;
  const tb = $('#chTodoBar'); if (tb) tb.innerHTML = chTodoBar();
}
function chPaintFoot() { const f = $('#chFoot'); if (!f) return; const v = ($('#chIn') || {}).value || ''; f.innerHTML = chComposer(); const i = $('#chIn'); if (i) { i.value = v; chGrow(); i.focus(); } }
function chGrow() { const i = $('#chIn'); if (!i) return; i.style.height = 'auto'; i.style.height = Math.min(140, i.scrollHeight) + 'px'; const w = $('#chwin'); if (w) w.classList.toggle('typing', !!i.value.trim()); }

/* ---------- loading and keeping up to date ---------- */
function chMerge(list) {
  let fresh = 0; const by = new Map(CH.msgs.map(m => [m.id, m]));
  for (const m of list) { if (!by.has(m.id)) { if (!m.mine && !m.del) fresh++; } by.set(m.id, m); }
  CH.msgs = [...by.values()].sort((a, b) => a.id - b.id); CH.todos = CH.msgs.filter(m => m.todo && !m.done && !m.del).concat(CH.todos.filter(t => !by.has(t.id))).sort((a, b) => a.id - b.id);
  return fresh;
}
async function chOpen() {
  if (CH.open) return; CH.open = true; CH.loading = true; CH.msgs = []; CH.todos = []; CH.reply = null; CH.todo = false; CH.pend = null; CH.todoOpen = false; CH.firstUnread = 0;
  document.body.insertAdjacentHTML('beforeend', chHtml()); document.body.classList.add('chopen'); chDockSync(); chLs('chDockOpen', '1'); requestAnimationFrame(() => { const w = $('#chwin'); if (w) w.classList.add('in'); });
  try {
    const d = await api('/op', { op: 'chatList', a: {} });
    CH.loading = false; CH.msgs = d.msgs; CH.todos = d.todos || []; CH.reads = d.reads; CH.since = d.now; CH.more = d.more; CH.myLast = d.myLast; CH.keepDays = d.keepDays || 60; CH.reacts = d.reacts || CH.reacts;
    const fu = CH.msgs.find(m => m.id > CH.myLast && !m.mine && !m.del); CH.firstUnread = fu ? fu.id : 0;
    const w = $('#chwin'); if (!w) return; w.outerHTML = chHtml(); $('#chwin').classList.add('in', 'ready');
    const u = $('#chUnread'), l = $('#chList'); if (u) l.scrollTop = Math.max(0, u.offsetTop - 70); else l.scrollTop = l.scrollHeight;
    l.addEventListener('scroll', chScroll, { passive: true }); chSeen(); if (!matchMedia('(pointer:coarse)').matches) { const i = $('#chIn'); if (i) i.focus(); }
  } catch (e) { chClose(); throw e; }
  clearInterval(CH.timer); CH.timer = setInterval(chPoll, 4000);
}
function chClose(keep) { if (!keep) chLs('chDockOpen', '0'); CH.open = false; document.body.classList.remove('chdock'); clearInterval(CH.timer); CH.timer = 0; if (typeof micStop === 'function') micStop(); const w = $('#chwin'); if (w) w.remove(); document.body.classList.remove('chopen'); chPaintBtn(); }
function chScroll() {
  const j = $('#chJump'); if (!j) return; const near = chNearBottom(); j.hidden = near; if (near) { const n = $('#chJumpN'); if (n) n.hidden = true; CH.newBelow = 0; chSeen(); }
}
async function chSeen() {
  if (!CH.open || document.visibilityState !== 'visible' || !chNearBottom()) return; const top = CH.msgs.length ? CH.msgs[CH.msgs.length - 1].id : 0; if (!top || top <= CH.myLast) return;
  CH.myLast = top; try { const r = await api('/op', { op: 'chatSeen', a: { upTo: top } }); if (S && r.counts) S.chat = r.counts; chPaintBtn(); } catch (e) { /* the next look tries again */ }
}
async function chPoll() {
  if (!CH.open || CH.busy || CH.loading) return; CH.busy = true;
  try {
    if (document.visibilityState !== 'visible' && Date.now() - (CH.lastPoll || 0) < 30000) return; CH.lastPoll = Date.now();   // a tab nobody is looking at checks every 30 seconds
    const d = await api('/op', { op: 'chatList', a: { since: CH.since } }); if (!CH.open) return; if (typeof clCheck === 'function') clCheck(d.counts); if (d.counts && d.counts.hint) chHintPop(d.counts.hint);
    const have = new Map(CH.msgs.map(m => [m.id, m.upd])); d.msgs = d.msgs.filter(m => have.get(m.id) !== m.upd);   // the server sends the newest once more (same millisecond): only real changes count
    const readsChanged = JSON.stringify(d.reads) !== JSON.stringify(CH.reads); CH.reads = d.reads; CH.since = d.now;
    if (d.msgs.length || readsChanged) {
      const near = chNearBottom(), fresh = chMerge(d.msgs); chPaintList();
      if (fresh) { if (near && document.visibilityState === 'visible') chSeen(); else { CH.newBelow = (CH.newBelow || 0) + fresh; const j = $('#chJump'), n = $('#chJumpN'); if (j) j.hidden = false; if (n) { n.hidden = false; n.textContent = chBadge(CH.newBelow); } } chBeep(); if (document.visibilityState !== 'visible') chNotify(d.msgs.filter(m => !m.mine && !m.del).pop()); }
    }
  } catch (e) { if (e.status === 401) chClose(); } finally { CH.busy = false; }
}
// While the chat is closed: ask for the two numbers every 15 seconds; a new message makes the sound, the badge and (if allowed) a pop-up.
async function chWatch() {
  if (!S || !S.me || CH.open || typeof M !== 'undefined' && M) return;
  if (CH.pushFor !== S.me.name + '|' + S.config.name) { CH.pushFor = S.me.name + '|' + S.config.name; CH.pushOn = false; chPushOn().catch(() => {}); }   // once per login and hotel: this browser's notifications belong to who is signed in now
  if (!CH.restored) { CH.restored = true; if (chLs('chDockOpen') === '1' && chDocked() && !(typeof phApp === 'function' && phApp())) return run(chOpen); }   // it was open before the page reloaded: open again
  if (location.hash === '#chat') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* stays */ } return run(chOpen); }   // opened from a notification
  try {
    const d = await api('/op', { op: 'chatCount', a: {} }), c = d.counts, was = CH.lastCount; CH.lastCount = c.unread; S.chat = c; chPaintBtn(); if (typeof clCheck === 'function') clCheck(c); if (c.hint) chHintPop(c.hint);
    if (c.unread > was && was >= 0 && c.last && c.last.id !== CH.lastNotified) { CH.lastNotified = c.last.id; chBeep(); chNotify({ name: c.last.name, text: c.last.text, pic: !c.last.text }); chToast(c.last); }
    else if (was < 0 && c.unread && !CH.greeted) { CH.greeted = true; chToast({ name: '', text: c.unread + ' new message' + (c.unread === 1 ? '' : 's') + ' in Staff Chat' + (c.todo ? ' · ' + c.todo + ' to do' : '') }); }
  } catch (e) { /* signed out or offline: the main screen handles it */ }
}
function chToast(x) {
  const old = $('#chToast'); if (old) old.remove();
  document.body.insertAdjacentHTML('beforeend', `<button type="button" class="chtoast" id="chToast" data-ch="open"><span class="chav" style="background:${x.name ? chColor(x.name) : '#1e9e5a'}">${x.name ? esc(chInitials(x.name)) : CH_IC.chat}</span><span class="chtoasttx">${x.name ? `<b>${esc(x.name)}</b>` : '<b>Staff Chat</b>'}<span>${esc(x.text || 'Photo')}</span></span></button>`);
  clearTimeout(chToast.t); chToast.t = setTimeout(() => { const t = $('#chToast'); if (t) t.remove(); }, 7000);
}
function chNotify(m) {
  try {
    if (CH.pushOn) return;   // this browser gets real notifications from the server (chPushOn): not twice
    if (!m || !('Notification' in window) || Notification.permission !== 'granted') return;
    const n = new Notification(m.name + ' · ' + S.config.name, { body: m.text || '📷 Photo', icon: 'icon.png', tag: 'hotel-desk-chat', renotify: true });
    n.onclick = () => { window.focus(); n.close(); run(chOpen); };
  } catch (e) { /* pop-ups are a convenience */ }
}

// Real notifications, also when Hotel Desk is closed (Chrome, Edge, Firefox; Chrome on an Android phone). The Android app cannot do this.
const chPushCan = () => { try { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !(typeof phApp === 'function' && phApp()); } catch (e) { return false; } };
const chB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const chUnB64 = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(s + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0)); };
// In the phone/tablet app (Dec 7): the app gives its Firebase token (getPushToken); the server sends there. The app calls window.chAppToken when a token arrives later.
const chAppTok = () => { try { const b = typeof appBridge === 'function' && appBridge(); return b && typeof b.getPushToken === 'function' ? String(b.getPushToken() || '') : ''; } catch (e) { return ''; } };
window.chOpenFromApp = () => { try { if (S && S.me && !CH.open) run(chOpen); } catch (e) { /* the chat button still works */ } };   // tapped a notification while the app was open in the background
window.chAppToken = t => { try { if (t && S && S.me) api('/op', { op: 'chatPushSub', a: { sub: { fcm: String(t) } } }).then(() => { CH.pushOn = true; CH.appTok = String(t); }).catch(() => {}); } catch (e) { /* next time */ } };
async function chPushOn() {
  const at = chAppTok(); if (at) { await api('/op', { op: 'chatPushSub', a: { sub: { fcm: at } } }); CH.pushOn = true; CH.appTok = at; return true; }
  if (!chPushCan() || Notification.permission !== 'granted' || !S || !S.me) return false;
  const reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
  const d = await api('/op', { op: 'chatPushKey', a: {} }); if (!d.pushKey) return false;
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options && sub.options.applicationServerKey && chB64(sub.options.applicationServerKey) !== d.pushKey) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chUnB64(d.pushKey) });
  await api('/op', { op: 'chatPushSub', a: { sub: sub.toJSON() } }); CH.pushOn = true; return true;
}
// Signing out on this computer: its notifications stop (the next person who signs in here gets their own).
async function chPushOff() {
  try { const at = CH.appTok || chAppTok(); if (at) { CH.pushOn = false; await api('/op', { op: 'chatPushOff', a: { endpoint: 'fcm:' + at } }); return; } } catch (e) { /* signed out anyway */ }
  try { if (!chPushCan()) return; const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription(); CH.pushOn = false; if (sub) await api('/op', { op: 'chatPushOff', a: { endpoint: sub.endpoint } }); } catch (e) { /* signed out anyway */ }
}
try { if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.hdChat === 'open' && S && S.me && !CH.open) run(chOpen); if (e.data && e.data.hdChat === 'poke' && S && S.me) { if (CH.open) { CH.lastPoll = 0; chPoll(); } else chWatch(); } }); } catch (e) { /* no notifications in this browser */ }

/* ---------- AI suggestions: "104 is smoking" -> a pop-up on every desk screen -> the guest's folio opens with the charge filled in -> YES ---------- */
const chHintSeen = () => { try { return JSON.parse(localStorage.getItem('chHintSeen') || '[]'); } catch (e) { return []; } };
const chHintMark = id => { try { const l = chHintSeen().filter(x => x !== id).concat(id).slice(-60); localStorage.setItem('chHintSeen', JSON.stringify(l)); } catch (e) { /* private mode */ } };
const CH_COND = { R: 'Clean', C: 'Clean', D: 'Dirty' };   // two states: Clean / Dirty
// h: { id, name, text, room, res, guest, amount, code, note, label, wo, hk, cond, done }. Shown once per suggestion on each screen; any screen acting on it closes it everywhere.
function chHintPop(h) {
  if (!h || h.done || !S || !S.me || ['hk', 'hks'].includes(S.me.role) || chHintSeen().includes(h.id) || $('#chHintPop')) return;
  const usd = h.amount ? '$' + money(h.amount) : '';
  document.body.insertAdjacentHTML('beforeend', `<div class="chhintpop" id="chHintPop" role="alertdialog" aria-label="AI suggestion" data-id="${h.id}"><div class="chhpTop"><span class="chhpAi">✨ AI</span><span class="chhpFrom">${esc(h.name || '')}: “${esc(h.text || '')}”</span><button type="button" class="chhpX" data-ch="hintNo" data-id="${h.id}" aria-label="Close">${CH_IC.close}</button></div>
    <div class="chhpMain">${h.hk ? `Mark room <b>${esc(h.room)}</b> as <b>${esc(CH_COND[h.cond] || h.word)}</b>?` : h.wo ? `Open a <b>work order</b> for room <b>${esc(h.room)}</b>?` : `Charge ${usd ? '<b>' + usd + '</b> ' : 'the '}<b>${esc(h.note.toLowerCase())}</b> to room <b>${esc(h.room)}</b> · ${esc(h.guest)}${h.out ? ' <i>(checked out today)</i>' : ''}?`}</div>
    <div class="chhpBtns"><button type="button" class="btn sm" data-ch="hintNo" data-id="${h.id}">No</button><button type="button" class="btn sm green" data-ch="hintYes" data-id="${h.id}">${h.hk ? 'Yes, mark ' + esc(CH_COND[h.cond] || h.word) : h.wo ? 'Yes, open it' : 'Yes, open room ' + esc(h.room)}</button></div></div>`);
  CH.popHint = h; chBeep();
}
const chHintClose = () => { const p = $('#chHintPop'); if (p) p.remove(); };
// Opens the guest's folio with "Post a charge" already filled in (charge, amount, comment). The desk checks it and presses YES. Nothing is posted before that.
async function chHintGo(h, ids) {
  chHintClose(); (ids || []).forEach(chHintMark); if (!chDocked()) chClose();
  if (h.hk) {   // housekeeping status from Staff Chat: set the room clean / dirty / ready right away, then close the suggestion everywhere
    await op('roomCond', { rooms: [h.room], cond: h.cond });
    api('/op', { op: 'chatHintDone', a: { ids } }).catch(() => {});
    if (typeof refresh === 'function') await refresh();
    return toast('Room ' + h.room + ' marked ' + (CH_COND[h.cond] || h.word) + '.');
  }
  if (h.wo) { view.name = 'wo'; render(); CH.hintFor = { ids, what: 'done' }; api('/op', { op: 'chatHintDone', a: { ids } }).catch(() => {}); return toast('Work Orders: tap "+ New" for room ' + h.room + '.'); }
  if (!h.res) return toast('Nobody is checked in to room ' + h.room + '.');
  await openFolio(h.res); if (!FO || !FO.res || FO.res.id !== h.res) return;
  postOpen('charge'); const code = $('#p_code'); if (code && h.code && [...code.options].some(o => o.value === h.code)) code.value = h.code;
  if (h.amount) $('#p_amt').value = (h.amount / 100).toFixed(2); $('#p_note').value = h.note + ' (from Staff Chat)';
  const inc = $('#p_incl'); if (inc) inc.checked = false; if (typeof chargeTaxHint === 'function') chargeTaxHint();
  const b = document.querySelector('#postBox [data-act=postSave]'); if (b) { b.textContent = 'Yes, post it'; b.classList.add('chhpGo'); CH.hintPending = { res: h.res, ids: ids || [] }; b.scrollIntoView({ block: 'center' }); if (h.amount) b.focus(); else $('#p_amt').focus(); }
  toast(h.amount ? 'Check the charge, then press "Yes, post it".' : 'Type the amount, then press "Yes, post it".');
}
// app.js calls this after a charge was posted: the suggestion it came from is closed on every screen.
function chHintPosted() { const p = CH.hintPending; CH.hintPending = null; const ids = p && FO && FO.res && FO.res.id === p.res ? p.ids : []; if (ids.length) api('/op', { op: 'chatHintDone', a: { ids, attach: true } }).then(r => { if (r.attached) { toast('The photo from Staff Chat was attached to this guest.'); if (typeof GP !== 'undefined') { GP.fo = null; if (FO && typeof gpFolioHook === 'function') gpFolioHook(); } } if (r.counts && S) S.chat = r.counts; if (CH.open) { CH.lastPoll = 0; chPoll(); } }).catch(() => {}); }

/* ---------- sending ---------- */
async function chSend() {
  const i = $('#chIn'), text = (i ? i.value : '').trim(); if (!text || CH.sending) return; CH.sending = true;
  try {
    const d = await api('/op', { op: 'chatPost', a: { text, reply: CH.reply ? CH.reply.id : 0, todo: CH.todo } });
    if (i) i.value = ''; CH.reply = null; CH.todo = false; CH.firstUnread = 0; chMerge([d.msg]); CH.myLast = d.msg.id; chPaintList('bottom'); chPaintFoot();
  } finally { CH.sending = false; }
}
// A photo from the camera or the gallery: kept sharp (up to 2400 pixels on the long side, high quality), with a small preview for the chat list.
const chLoadImg = file => new Promise((res, rej) => { const bad = () => rej(new Error('That file is not a picture this device can open.')), fr = new FileReader(); fr.onerror = bad; fr.onload = () => { const im = new Image(); im.onload = () => res(im); im.onerror = bad; im.src = fr.result; }; fr.readAsDataURL(file); });
function chDraw(im, max, q) {
  const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.max(1, Math.round(im.naturalWidth * s)), h = Math.max(1, Math.round(im.naturalHeight * s)), c = document.createElement('canvas');
  c.width = w; c.height = h; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h); return { url: c.toDataURL('image/jpeg', q), w, h };
}
async function chPicked(file) {
  if (!file) return; if (!/^image\//.test(file.type || 'image/')) return toast('Pick a photo.', true);
  const im = await chLoadImg(file); let full = null;
  for (const [max, q] of [[2400, .92], [2400, .86], [2048, .86], [1800, .84], [1600, .82], [1280, .8]]) { full = chDraw(im, max, q); if (full.url.length < 1650000) break; }
  if (full.url.length >= 1850000) return toast('That photo is too big to send.', true);
  let th = chDraw(im, 520, .8); if (th.url.length > 110000) th = chDraw(im, 400, .7);
  CH.pend = { full: full.url, thumb: th.url, w: full.w, h: full.h };
  $('#chOver').innerHTML = `<div class="chprev"><div class="chprevhead"><button type="button" class="chhb" data-ch="pendX" aria-label="Cancel">${CH_IC.close}</button><b>Send photo</b></div><div class="chprevimg"><img src="${full.url}" alt="The photo to send"></div>
    <div class="chcomp"><div class="chbox"><textarea id="chCap" rows="1" maxlength="2000" placeholder="Add a caption…" aria-label="Caption"></textarea><button type="button" class="chtool pinb${CH.todo ? ' on' : ''}" data-ch="todoMode2" aria-label="Send as a to-do" title="Send as a to-do">${CH_IC.pin}</button></div><button type="button" class="chsend" data-ch="sendPic" aria-label="Send">${CH_IC.send}</button></div></div>`;
  if (!matchMedia('(pointer:coarse)').matches) $('#chCap').focus();
}
async function chSendPic() {
  const p = CH.pend; if (!p || CH.sending) return; CH.sending = true; const b = document.querySelector('.chprev .chsend'); if (b) b.classList.add('wait');
  try {
    const d = await api('/op', { op: 'chatPost', a: { text: ($('#chCap') || {}).value || '', photo: p.full, thumb: p.thumb, w: p.w, h: p.h, reply: CH.reply ? CH.reply.id : 0, todo: CH.todo } });
    CH.pend = null; CH.reply = null; CH.todo = false; $('#chOver').innerHTML = ''; chMerge([d.msg]); CH.myLast = d.msg.id; chPaintList('bottom'); chPaintFoot();
  } finally { CH.sending = false; if (b) b.classList.remove('wait'); }
}
async function chPhoto(id) {
  const m = CH.msgs.find(x => x.id === id); if (!m || !m.pic) return;
  $('#chOver').innerHTML = `<div class="chview" data-ch="viewX"><div class="chviewhead"><button type="button" class="chhb" data-ch="viewX" aria-label="Close">${CH_IC.back}</button><div><b>${esc(m.mine ? 'You' : m.name)}</b><span>${chDayName(m.at)}, ${chTime(m.at)}</span></div>${typeof gpViewBtn === 'function' ? gpViewBtn(id) : ''}<a class="chhb" id="chSave" aria-label="Save the photo" title="Save the photo">${CH_IC.dl}</a></div><div class="chviewimg"><img id="chFull" src="${m.pic.thumb}" class="soft" alt="Photo from ${esc(m.name)}"></div></div>`;
  const d = await api('/op', { op: 'chatPhoto', a: { id } }), im = $('#chFull'); if (!im) return; im.src = d.dataUrl; im.classList.remove('soft');
  const a = $('#chSave'); if (a) { a.href = d.dataUrl; a.download = 'hotel-chat-' + new Date(m.at).toISOString().slice(0, 10) + '-' + id + '.jpg'; }
}

/* ---------- the menu of one message ---------- */
function chMenu(id) {
  const m = CH.msgs.find(x => x.id === id); if (!m || m.del) return; const can = m.mine || boss();
  const b = (act, label, cls) => `<button type="button" class="${cls || ''}" data-ch="${act}" data-id="${id}">${label}</button>`;
  $('#chOver').innerHTML = `<div class="chsheetback" data-ch="sheetX"><div class="chsheet" role="menu"><div class="chsheetreact">${CH.reacts.map(e => `<button type="button" class="${m.react && m.react[e] && m.react[e].some(p => p.mine) ? 'on' : ''}" data-ch="react" data-id="${id}" data-e="${e}">${e}</button>`).join('')}</div>
    <div class="chsheetprev"><b style="color:${chColor(m.name)}">${esc(m.mine ? 'You' : m.name)}</b> ${m.pic ? '📷 ' : ''}${esc((m.text || 'Photo').slice(0, 90))}</div>
    ${b('reply', CH_IC.reply + 'Reply')}${m.todo ? (m.done ? b('undone', CH_IC.undo + 'Not done yet') : b('done', CH_IC.check + 'Mark as done')) + b('untodo', CH_IC.pin + 'Remove the to-do pin') : b('todo', CH_IC.pin + 'Pin as a to-do')}${m.text ? b('copy', CH_IC.copy + 'Copy the text') : ''}${can ? b('del', CH_IC.trash + 'Delete', 'danger') : ''}${b('sheetX', 'Cancel', 'q')}</div></div>`;
}
async function chAct(name, a) {
  const d = await api('/op', { op: name, a }); if (d.msg) chMerge([d.msg]); if (name === 'chatDelete') { const m = CH.msgs.find(x => x.id === d.id); if (m) { Object.keys(m).forEach(k => { if (!['id', 'at', 'mine', 'name', 'role'].includes(k)) delete m[k]; }); m.del = true; } CH.todos = CH.todos.filter(t => t.id !== d.id); }
  if (name === 'chatDone' || name === 'chatTodo') CH.todos = CH.todos.filter(t => t.id !== a.id).concat(d.msg && d.msg.todo && !d.msg.done ? [d.msg] : []).sort((x, y) => x.id - y.id);
  if (d.counts && S) S.chat = d.counts; if (!CH.todos.length) CH.todoOpen = false; chPaintList();
}
function chJumpTo(id) {
  const el = document.querySelector(`#chList .chrow[data-id="${id}"]`); if (!el) return toast('That message is further up. Tap "Load earlier messages".');
  el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600);
}
async function chOlder() {
  if (!CH.msgs.length) return; const d = await api('/op', { op: 'chatList', a: { before: CH.msgs[0].id } });
  const by = new Map(CH.msgs.map(m => [m.id, m])); for (const m of d.msgs) by.set(m.id, m); CH.msgs = [...by.values()].sort((a, b) => a.id - b.id); CH.more = d.more; chPaintList('top');
}
function chRoom(no) {
  const g = S.res.find(r => r.status === 'inhouse' && String(r.room).toLowerCase() === String(no).toLowerCase());
  if (!g) return toast('Nobody is checked in to room ' + no + ' right now.'); if (!chDocked()) chClose(); else if (document.activeElement) document.activeElement.blur(); if (typeof openRes === 'function') run(() => openRes(g.id));
}

document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-ch]'); if (!el) return; const a = el.dataset.ch, id = +el.dataset.id || 0;
  if (a === 'menu') { if (e.target.closest('a, button, .chquote')) return; if (window.getSelection && String(window.getSelection())) return; e.preventDefault(); return chMenu(id); }
  e.preventDefault(); e.stopPropagation();
  if (a === 'open') { const t = $('#chToast'); if (t) t.remove(); if (CH.open) return; return run(chOpen); }
  if (a === 'close') return chClose();
  if (a === 'send') return run(chSend);
  if (a === 'pick') { const f = $('#chFile'); if (f) { f.value = ''; f.click(); } return; }
  if (a === 'todoMode') { CH.todo = !CH.todo; return chPaintFoot(); }
  if (a === 'todoMode2') { CH.todo = !CH.todo; el.classList.toggle('on', CH.todo); return; }
  if (a === 'pendX') { CH.pend = null; $('#chOver').innerHTML = ''; return chPaintFoot(); }
  if (a === 'sendPic') return run(chSendPic);
  if (a === 'photo') return run(() => chPhoto(id));
  if (a === 'viewX') { if (e.target.closest('#chSave, [data-gp]') || (e.target.closest('.chviewimg img') && !el.classList.contains('chhb'))) return; $('#chOver').innerHTML = ''; return; }
  if (a === 'sheetX') { if (el.classList.contains('chsheetback') && e.target !== el) return; $('#chOver').innerHTML = ''; return; }
  if (a === 'bottom') { chToBottom(true); return; }
  if (a === 'todos') { CH.todoOpen = !CH.todoOpen; $('#chTodoBar').innerHTML = chTodoBar(); return; }
  if (a === 'jump') { CH.todoOpen = false; $('#chTodoBar').innerHTML = chTodoBar(); return chJumpTo(id); }
  if (a === 'hint') { const m = CH.msgs.find(x => x.id === id); if (m && m.hint) return run(() => chHintGo(m.hint, [id])); return; }
  if (a === 'hintYes') { const h = CH.popHint && CH.popHint.id === id ? CH.popHint : null; if (h) return run(() => chHintGo(h, [id])); return chHintClose(); }
  if (a === 'hintNo') { chHintClose(); chHintMark(id); return; }   // only this screen: another desk may still want to act on it
  if (a === 'older') return run(chOlder);
  if (a === 'room') return chRoom(el.dataset.no);
  if (a === 'replyX') { CH.reply = null; return chPaintFoot(); }
  if (a === 'lockOn') { chLs('chLockAsked', '1'); if (typeof phLockToggle === 'function') phLockToggle(); $('#chBanner').innerHTML = chBanner(); return; }
  if (a === 'lockNo') { chLs('chLockAsked', '1'); $('#chBanner').innerHTML = chBanner(); return; }
  if (a === 'notifOn') { chLs('chNotifAsked', '1'); try { Notification.requestPermission().then(p => { if (p === 'granted') { toast('Notifications are on for this browser.'); chPushOn().catch(() => {}); } const bn = $('#chBanner'); if (bn) bn.innerHTML = chBanner(); }); } catch (er) { /* old browser */ } return; }
  if (a === 'notifNo') { chLs('chNotifAsked', '1'); $('#chBanner').innerHTML = chBanner(); return; }
  // the rest come from the message menu (or the buttons on a bubble)
  if (a === 'react') { $('#chOver').innerHTML = ''; return run(() => chAct('chatReact', { id, emoji: el.dataset.e })); }
  if (a === 'done') { $('#chOver').innerHTML = ''; return run(() => chAct('chatDone', { id })); }
  if (a === 'undone') { $('#chOver').innerHTML = ''; return run(() => chAct('chatDone', { id, undo: true })); }
  if (a === 'todo') { $('#chOver').innerHTML = ''; return run(() => chAct('chatTodo', { id })); }
  if (a === 'untodo') { $('#chOver').innerHTML = ''; return run(() => chAct('chatTodo', { id, on: false })); }
  if (a === 'reply') { $('#chOver').innerHTML = ''; const m = CH.msgs.find(x => x.id === id); if (m) { CH.reply = { id, name: m.name, mine: m.mine, text: m.text, pic: !!m.pic }; chPaintFoot(); } return; }
  if (a === 'copy') { $('#chOver').innerHTML = ''; const m = CH.msgs.find(x => x.id === id); if (m && navigator.clipboard) navigator.clipboard.writeText(m.text).then(() => toast('Copied.'), () => {}); return; }
  if (a === 'del') { $('#chOver').innerHTML = `<div class="chsheetback" data-ch="sheetX"><div class="chsheet" role="alertdialog"><div class="chsheetask">Delete this message for everyone?</div><button type="button" class="danger" data-ch="del2" data-id="${id}">${CH_IC.trash}Delete</button><button type="button" class="q" data-ch="sheetX">Cancel</button></div></div>`; return; }
  if (a === 'del2') { $('#chOver').innerHTML = ''; return run(() => chAct('chatDelete', { id })); }
}, true);
document.addEventListener('change', e => { if (e.target.id === 'chFile') { const f = e.target.files && e.target.files[0]; run(() => chPicked(f)); } });
document.addEventListener('input', e => { if (e.target.id === 'chIn') chGrow(); if (e.target.id === 'chCap') { e.target.style.height = 'auto'; e.target.style.height = Math.min(110, e.target.scrollHeight) + 'px'; } });
document.addEventListener('keydown', e => {
  if (!CH.open) return;
  if (e.key === 'Escape') { const w = $('#chwin'), o0 = $('#chOver'); if (chDocked() && !(o0 && o0.innerHTML) && !(w && w.contains(document.activeElement))) return;   // beside Hotel Desk: Escape belongs to the screen being worked on
    e.preventDefault(); e.stopPropagation(); const o = $('#chOver'); if (o && o.innerHTML) { o.innerHTML = ''; CH.pend = null; return; } if (CH.reply) { CH.reply = null; return chPaintFoot(); } if (chDocked()) { if (document.activeElement) document.activeElement.blur(); return; } return chClose(); }   // beside Hotel Desk it only closes with its X
  if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) { if (e.target.id === 'chIn') { e.preventDefault(); run(chSend); } else if (e.target.id === 'chCap') { e.preventDefault(); run(chSendPic); } }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('chbub')) { e.preventDefault(); chMenu(+e.target.dataset.id); }
}, true);
document.addEventListener('paste', e => { if (!CH.open || e.target.id !== 'chIn') return; const f = [...((e.clipboardData || {}).files || [])].find(x => /^image\//.test(x.type)); if (f) { e.preventDefault(); run(() => chPicked(f)); } });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (CH.open) { chPoll(); chSeen(); } else chWatch(); } });
setInterval(chWatch, 15000); setTimeout(chWatch, 2500);
