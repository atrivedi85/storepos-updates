/* TrivediAI "Your apps" (Dec 20 2026). TrivediAI can look things up, read only, in the person's OWN apps on trivedipos.com (Hotel Desk, Store POS, Back Office),
   only the ones this login already has. This file adds the "Your apps" button in the sidebar, a panel with one on / off switch per app (kept in this browser,
   default on), and the small source chip under an answer that used an app ("From Hotel Desk · Evansville Inn & Suites").
   Dec 2026: the same panel has the "Gmail" and "Calendar" cards (connect your own, read only; "From Gmail" / "From Calendar" chips).
   Server for those: cloud/src/ai-connect.js (/api/tai/connect...). The app password / calendar address is typed here once and never comes back.
   Server: cloud/src/ai-apps.js (GET /api/tai/apps, and the lookups inside /api/tai/part). app.js calls TaiApps.mount(...), TaiApps.wanted() when a question is sent, TaiApps.chips(message). */
(() => {
'use strict';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PLUG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3v5M15 3v5M6 8h12v4a6 6 0 01-12 0V8zM12 18v3"/></svg>';
const KEY = 'tai.apps.off';
const $ = s => document.querySelector(s);
let call = null, list = [], msg = '', loaded = false;
let conn = null, form = '', working = '', cmsg = {}, shown = {}, typed = {};   // Gmail / Calendar: what is connected, which form is open, errors, test results
const off = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch (e) { return []; } };
const setOff = a => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) { /* private mode: the switch lasts until the page closes */ } };
const isOn = id => !off().includes(id);
const personal = () => (conn ? [].concat(conn.gmail || conn.imap ? ['mail'] : [], conn.cal ? ['calendar'] : []) : []);   // connected = switched on; Disconnect is the off switch
function wanted() { return list.filter(a => isOn(a.id)).map(a => a.id).concat(personal()); }   // the apps left switched on (the website still checks what this login really has)
/* ---------- an e-mail draft TrivediAI wrote: the person sends it themselves ---------- */
const edits = new Map();   // draft id -> what was typed into its card (the chat is redrawn often)
const URL_MAX = 1900;
function composeUrl(d, body) {   // nothing but the draft's own fields ever goes into the address
  const e = encodeURIComponent, make = b => (d.gmail ? 'https://mail.google.com/mail/?view=cm&fs=1' + (d.to ? '&to=' + e(d.to) : '') + (d.cc ? '&cc=' + e(d.cc) : '') + '&su=' + e(d.subject) + (b ? '&body=' + e(b) : '')
    : 'mailto:' + e(d.to || '').replace(/%40/g, '@').replace(/%2C%20/g, ',') + '?subject=' + e(d.subject) + (d.cc ? '&cc=' + e(d.cc) : '') + (b ? '&body=' + e(b) : ''));
  const full = make(body); return full.length <= URL_MAX ? { url: full, whole: true } : { url: make(''), whole: false };
}
function draftCard(d) {
  const body = edits.has(d.id) ? edits.get(d.id) : String(d.body || ''), c = composeUrl(d, body);
  const a = (url, text, cls) => '<a class="btn ' + cls + ' sm" data-dact="' + (cls === 'sun' ? 'open' : 'new') + '" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + text + '</a>';
  return '<div class="draft" data-draft="' + esc(d.id) + '" data-gmail="' + (d.gmail ? 1 : 0) + '"><div class="dhead"><b>E-mail draft</b><span>' + (d.saved ? 'Saved to your Drafts' : 'Not saved to Drafts') + '</span></div>' +
    '<dl><dt>To</dt><dd data-f="to">' + (d.to ? esc(d.to) : '<i>add the address before sending</i>') + '</dd>' + (d.cc ? '<dt>Cc</dt><dd data-f="cc">' + esc(d.cc) + '</dd>' : '') + '<dt>Subject</dt><dd data-f="subject">' + esc(d.subject) + '</dd></dl>' +
    '<textarea rows="' + Math.min(14, Math.max(4, body.split('\n').length + 1)) + '" aria-label="Text of the draft">' + esc(body) + '</textarea>' +
    '<div class="acts">' + (d.saved && d.gmail ? a('https://mail.google.com/mail/#drafts', 'Open in Gmail', 'sun') + a(c.url, 'Open as new e-mail', 'line') : a(c.url, d.gmail ? 'Open in Gmail' : 'Open in my e-mail app', 'sun')) + '<button type="button" class="btn line sm" data-dact="copy">Copy</button></div>' +
    '<p class="hint">' + (d.saved ? 'Saved to your Drafts. Nothing is sent until you press Send in ' + (d.gmail ? 'Gmail' : 'your e-mail app') + '.' : 'Your mailbox did not take the draft. Nothing is sent: use Copy or Open, and press Send yourself.') +
    ' Changes typed here are used by Copy and Open as new e-mail, not by the copy in Drafts.' + (c.whole ? '' : ' This one is too long to carry into a new e-mail, so use Copy for the text.') + '</p></div>';
}
function draftData(box) {
  const f = k => { const x = box.querySelector('[data-f="' + k + '"]'); return x && !x.querySelector('i') ? x.textContent : ''; };
  return { id: box.dataset.draft, gmail: box.dataset.gmail === '1', to: f('to'), cc: f('cc'), subject: f('subject'), body: box.querySelector('textarea').value };
}
document.addEventListener('input', e => {
  const box = e.target && e.target.closest ? e.target.closest('.draft') : null; if (!box) return;
  const d = draftData(box); edits.set(d.id, d.body);
  const c = composeUrl(d, d.body); box.querySelectorAll('a[data-dact]').forEach(a => { if (!/#drafts$/.test(a.getAttribute('href'))) a.setAttribute('href', c.url); });
});
document.addEventListener('click', e => {
  const b = e.target && e.target.closest ? e.target.closest('.draft button[data-dact="copy"]') : null; if (!b) return;
  const d = draftData(b.closest('.draft')), text = (d.to ? 'To: ' + d.to + '\n' : '') + (d.cc ? 'Cc: ' + d.cc + '\n' : '') + 'Subject: ' + d.subject + '\n\n' + d.body;
  const done = t => { b.textContent = t; setTimeout(() => { b.textContent = 'Copy'; }, 1800); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => done('Copied'), () => done('Select the text and copy'));
  else done('Select the text and copy');
});
function chips(m) {
  const l = m && Array.isArray(m.src) ? m.src : []; if (!l.length) return '';
  const drafts = l.filter(x => x.draft).map(x => draftCard(x.draft)).join('');
  const seen = new Set(), out = [];
  for (const x of l) { const t = 'From ' + (x.name || 'your app') + (x.place ? ' \u00b7 ' + x.place : ''); if (seen.has(t)) continue; seen.add(t); out.push('<span class="srcchip" title="TrivediAI looked this up for you (read only)' + (x.what ? ': ' + esc(x.what) : '') + '">' + esc(t) + '</span>'); }
  return drafts + '<div class="srcchips" aria-label="Where this came from">' + out.join('') + '</div>';
}
const TZ = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } };
const CARDS = [
  { kind: 'gmail', title: 'Gmail', what: 'Read your e-mail to tell you what needs an answer, and write drafts for you.', who: c => 'Connected as ' + c.user },
  { kind: 'cal', title: 'Calendar', what: 'Read your calendar to tell you what is on today, tomorrow or this week.', who: c => 'Connected: ' + c.name + ' (' + c.host + ')' },
  { kind: 'imap', title: 'Other e-mail', what: 'A company or other mailbox (IMAP).', who: c => 'Connected as ' + c.user },
];
const field = (name, label, attrs, hint) => '<label class="cfield"><span>' + label + '</span><input name="' + name + '" ' + attrs + ' value="' + esc(typed[name] || '') + '" autocapitalize="none" autocorrect="off" spellcheck="false">' + (hint ? '<small>' + hint + '</small>' : '') + '</label>';
const link = (url, text) => '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + (text || url.replace('https://', '')) + '</a>';
function formHtml(kind) {
  let steps = '', fields = '';
  if (kind === 'gmail') {
    steps = '<p><b>You need a Google "app password"</b> (16 letters). It is not your normal password.</p><ol><li>Open ' + link('https://myaccount.google.com/security') + ' and make sure <b>2-Step Verification</b> is on.</li><li>Open ' + link('https://myaccount.google.com/apppasswords') + ' (or search "App passwords" in your Google Account).</li><li>Type a name, for example TrivediAI, and press <b>Create</b>.</li><li>Copy the 16 letters and paste them below. Spaces do not matter.</li></ol><p class="hint">Google\'s app password could also be used to send mail; TrivediAI only reads and saves drafts. You can delete it on that same Google page at any time.</p>';
    fields = field('user', 'Gmail address', 'type="email" autocomplete="off" required') + field('password', 'App password (16 letters)', 'type="password" autocomplete="new-password" required');
  } else if (kind === 'cal') {
    steps = '<p><b>Google Calendar</b> (easiest on a computer):</p><ol><li>Open ' + link('https://calendar.google.com') + ', press the gear, then <b>Settings</b>.</li><li>On the left, under "Settings for my calendars", click your calendar.</li><li>Find <b>Integrate calendar</b>, then copy <b>Secret address in iCal format</b>.</li></ol><p class="hint"><b>Outlook:</b> Settings, Calendar, Shared calendars, Publish a calendar, then copy the ICS link. <b>Apple:</b> share the calendar, turn on Public Calendar and copy the link.</p><p class="hint">Anyone who has this address can read your calendar, so paste it only here.</p>';
    fields = field('url', 'Calendar address', 'type="password" autocomplete="off" required placeholder="https://.../basic.ics"');
  } else {
    steps = '<p>Ask whoever runs the mailbox for the <b>incoming (IMAP) server</b> name. Use an app password if the provider offers one. Some company mail (Microsoft 365) does not allow this kind of sign-in.</p>';
    fields = field('host', 'IMAP server', 'type="text" autocomplete="off" required placeholder="imap.yourcompany.com"') + field('port', 'Port', 'type="text" inputmode="numeric" placeholder="993"', 'Leave empty for 993') + field('user', 'E-mail address or user name', 'type="text" autocomplete="off" required') + field('password', 'Password', 'type="password" autocomplete="new-password" required');
  }
  return '<form class="cform" data-form="' + kind + '"><div class="csteps">' + steps + '</div>' + fields + '<div class="acts"><button type="submit" class="btn sun"' + (working ? ' disabled' : '') + '>' + (working === kind ? 'Checking\u2026' : 'Connect') + '</button><button type="button" class="btn line" data-cact="cancel">Cancel</button></div></form>';
}
function cardHtml(card) {
  const k = card.kind, c = conn[k], r = shown[k];
  const test = r ? '<div class="ctest" role="status"><b>' + (k === 'cal' ? 'Next events' : 'Newest subjects') + '</b>' + (r.length ? '<ul>' + r.map(x => '<li><span>' + esc(x.title) + '</span><small>' + esc([x.from, x.when].filter(Boolean).join(' \u00b7 ')) + '</small></li>').join('') + '</ul>' : '<p class="hint">Nothing to show yet.</p>') + '</div>' : '';
  return '<li class="ccard" data-card="' + k + '"><div class="chead"><h3>' + card.title + '</h3>' + (c ? '<span class="con">' + esc(card.who(c)) + '</span>' : '<span class="hint">' + card.what + '</span>') + '</div>' +
    (cmsg[k] ? '<p class="err" role="alert">' + esc(cmsg[k]) + '</p>' : '') +
    (form === k && !c ? formHtml(k) : '<div class="acts">' + (c ? '<button type="button" class="btn line" data-cact="test" data-kind="' + k + '"' + (working ? ' disabled' : '') + '>' + (working === k ? 'Testing\u2026' : 'Test') + '</button><button type="button" class="btn line danger" data-cact="remove" data-kind="' + k + '">Disconnect</button>' :
      conn.can ? '<button type="button" class="btn line" data-cact="open" data-kind="' + k + '">Connect ' + (k === 'imap' ? 'other e-mail' : card.title) + '</button>' : '') + '</div>') + test + '</li>';
}
function connHtml() {
  if (!conn) return '';
  return '<section class="connect" aria-labelledby="connT"><h2 id="connT">E-mail and calendar</h2><p class="hint"><b>TrivediAI can read your e-mail and save drafts. It cannot send or delete.</b> Connect your own, then ask "How\'s my day?", "Anything urgent in my e-mail?", "What\'s on tomorrow?" or "Draft a reply to Lee saying yes". You press Send yourself. You can also say "every weekday at 7am: how\'s my day".</p>' +
    '<ul class="clist">' + CARDS.map(cardHtml).join('') + '</ul>' +
    '<p class="hint">It can: read subjects, senders and message text, read your events, and put an e-mail in your Drafts when you ask. It cannot: send, delete, move or mark anything as read, open attachments, or add or change events. ' +
    'Only you can use your connection. The password or calendar address is locked on our server and never shown again. Your mailbox is not copied there; what is read to answer you goes only to our own AI computer, and the answer is saved in your chat. Disconnect erases the saved password. If your password or two-step sign-in is reset, your e-mail and calendar connections and the chats that used them are erased.</p></section>';
}
const redraw = () => { const d = $('#appsdlg'); if (!d || !d.hasAttribute('open')) return; const y = d.scrollTop; draw(); d.scrollTop = y; };
const setBtn = () => { const b = $('#appsBtn'); if (b) b.hidden = !(list.length || (conn && (conn.can || conn.gmail || conn.imap || conn.cal))); };
async function loadConn() { try { const r = await call('GET', 'connect'); conn = r && 'gmail' in r ? r : null; } catch (e) { conn = null; } setBtn(); redraw(); }
async function cact(act, kind) {
  if (act === 'cancel') { form = ''; typed = {}; cmsg = {}; return redraw(); }
  if (act === 'open') { form = kind; typed = {}; cmsg = {}; return redraw(); }
  if (working) return;
  cmsg[kind] = ''; delete shown[kind];
  if (act === 'remove' && !window.confirm('Disconnect? The saved password or address is erased and TrivediAI can no longer read it.')) return;
  working = kind; redraw();
  try {
    if (act === 'remove') conn = await call('POST', 'connect/remove', { kind });
    else shown[kind] = (await call('POST', 'connect/test', { kind, tz: TZ() })).items || [];
  } catch (e) { cmsg[kind] = e.message; }
  working = ''; redraw(); setBtn();
}
async function submit(f) {
  const kind = f.dataset.form, body = { kind, tz: TZ() };
  typed = {}; for (const i of f.querySelectorAll('input')) typed[i.name] = body[i.name] = i.value;
  if (working) return;
  working = kind; cmsg = {}; redraw();
  try { conn = await call('POST', 'connect', body); form = ''; typed = {}; } catch (e) { cmsg[kind] = e.message; }
  working = ''; redraw(); setBtn();
}
function draw() {
  const d = $('#appsdlg'); if (!d) return;
  const rows = list.map(a => '<li class="approw"><label class="memsw"><input type="checkbox" role="switch" data-app="' + esc(a.id) + '"' + (isOn(a.id) ? ' checked' : '') + '><span>' + esc(a.name) + '</span><small>' + esc(a.places.join(' \u00b7 ')) + '</small></label></li>').join('');
  d.querySelector('.kitbox').innerHTML = '<h2 id="appsT">Your apps</h2><p class="hint">TrivediAI can look things up in your own apps to answer you, for example how many rooms a hotel sold last night. It only reads: it never changes anything, and it only sees what your login can already open.</p>' +
    (msg ? '<p class="err" role="alert">' + esc(msg) + '</p>' : '') +
    (list.length ? '<ul class="applist">' + rows + '</ul>' : '<p class="memnone">' + (loaded ? 'No apps are connected to your login yet. Ask the owner to turn on Hotel Desk, Store POS or the Back Office for you.' : 'Loading\u2026') + '</p>') +
    '<p class="hint">The switches are kept in this browser. From these apps, passwords, card numbers and ID numbers are never shown to TrivediAI.</p>' + connHtml() + '<div class="acts"><button type="button" class="btn line" id="appsClose">Close</button></div>';
}
async function load() { try { const r = await call('GET', 'apps'); list = Array.isArray(r.apps) ? r.apps : []; msg = ''; } catch (e) { msg = e.message; } loaded = true; setBtn(); draw(); }
function mount(o) {
  call = o.api; if ($('#appsBtn')) return;
  const side = o.side || $('.side'), foot = side && side.querySelector('.sfoot'); if (!side) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'snew'; b.id = 'appsBtn'; b.hidden = true; b.innerHTML = PLUG + '<span>Your apps</span>'; side.insertBefore(b, foot || null);
  const d = document.createElement('dialog'); d.className = 'kit'; d.id = 'appsdlg'; d.setAttribute('aria-labelledby', 'appsT'); d.innerHTML = '<div class="kitbox"></div>'; (side.closest('.shell') || document.body).appendChild(d);
  b.onclick = () => { const sh = $('#sh'); if (sh) sh.classList.remove('open'); form = ''; typed = {}; cmsg = {}; shown = {}; draw(); d.showModal(); loadConn(); };
  d.addEventListener('click', e => { if (e.target.closest('#appsClose')) { typed = {}; form = ''; return d.close(); } const c = e.target.closest('[data-cact]'); if (c) cact(c.dataset.cact, c.dataset.kind); });
  d.addEventListener('submit', e => { const f = e.target.closest('form[data-form]'); if (f) { e.preventDefault(); submit(f); } });
  d.addEventListener('change', e => { const id = e.target && e.target.dataset && e.target.dataset.app; if (!id) return; const o2 = off().filter(x => x !== id); if (!e.target.checked) o2.push(id); setOff(o2); });
  load(); loadConn();
}
window.TaiApps = { mount, chips, wanted, _list: () => list };
})();
