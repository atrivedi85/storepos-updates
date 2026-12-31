/* TrivediAI "Plugins" (Dec 24 2026; it was called "Your apps"): the page with every connector and skill, search, All / Connectors / Skills, "Needs attention",
   a "..." menu per line and "Find and add more". New: GitHub (look only, cloud/src/ai-github.js) and Skills (cloud/src/ai-skills.js).
   From before (Dec 20 2026): TrivediAI can look things up, read only, in the person's OWN apps on trivedipos.com (Hotel Desk, Store POS, Back Office),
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
const personal = () => (conn ? [].concat(conn.gmail || conn.imap ? ['mail'] : [], conn.cal ? ['calendar'] : [], conn.github ? ['github'] : [], conn.gdrive ? ['drive'] : [], conn.sonos ? ['sonos'] : [], conn.spotify ? ['spotify'] : []).filter(isOn) : []);   // connected = switched on, until "Turn off" in its menu
function wanted() { return list.filter(a => isOn(a.id)).map(a => a.id).concat(personal(), window.TaiBooks && window.TaiBooks.wanted() ? ['books'] : []); }   // (Dec 30 2026: Ledger Desk, only while its tab is open with unlocked books: books.js)   // the apps left switched on (the website still checks what this login really has)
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
  const l = m && Array.isArray(m.src) ? m.src : [], sl = m && Array.isArray(m.skills) ? m.skills : []; if (!l.length && !sl.length) return '';
  const drafts = l.filter(x => x.draft).map(x => draftCard(x.draft)).join('');
  const seen = new Set(), out = [];
  for (const x of l) { const t = 'From ' + (x.name || 'your app') + (x.place ? ' \u00b7 ' + x.place : ''); if (seen.has(t)) continue; seen.add(t); out.push('<span class="srcchip" title="TrivediAI looked this up for you (read only)' + (x.what ? ': ' + esc(x.what) : '') + '">' + esc(t) + '</span>'); }
  for (const n of sl) out.push('<span class="srcchip skill" title="TrivediAI followed your saved instructions">Skill: ' + esc(n) + '</span>');
  return drafts + '<div class="srcchips" aria-label="Where this came from">' + out.join('') + '</div>';
}
const TZ = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } };
const svg = d => '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
const ICON = {
  hotel: ['#8ab8ff', svg('<path d="M3 19V6M3 15h18v4M21 15v-2a4 4 0 00-4-4h-6v6M7 12.5a1.8 1.8 0 100-3.6 1.8 1.8 0 000 3.6z"/>')],
  pos: ['#7fce9b', svg('<path d="M4 10h16l-1.5-5h-13L4 10zM5 10v9h14v-9M9 19v-5h6v5"/>')],
  office: ['#e6b566', svg('<path d="M3 7h18v11H3zM3 11h18M7 15h3"/>')],
  gmail: ['#f19a8e', svg('<path d="M3 6h18v12H3zM3 7l9 7 9-7"/>')], imap: ['#c4a6f2', svg('<path d="M3 6h18v12H3zM3 7l9 7 9-7"/>')],
  cal: ['#7cc7e8', svg('<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>')],
  github: ['#d7d3ca', svg('<path d="M7 4v11M7 20a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM17 9a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM17 9c0 4-5 4-9.5 6.5"/>')],
  skill: ['#ffc531', svg('<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h5"/>')],
};
// Dec 30 2026: Sonos, Spotify, Google Drive (the company's own sign-in page; server cloud/src/ai-oauth.js). Plain shapes, not the companies' logos.
ICON.sonos = ['#e8e6df', svg('<rect x="7" y="3" width="10" height="18" rx="2"/><circle cx="12" cy="14.5" r="3"/><path d="M12 7.2h.01"/>')];
ICON.spotify = ['#62d98a', svg('<circle cx="12" cy="12" r="9"/><path d="M8 9.8c2.8-.8 5.6-.5 8 .9M8.6 12.7c2.2-.6 4.4-.3 6.3.8M9.2 15.4c1.6-.4 3.1-.2 4.5.6"/>')];
ICON.gdrive = ['#f0c14b', svg('<path d="M9 4h6l6 10.5-3 5H6l-3-5L9 4zM9 4l6 10.5M3 14.5h18M15 4L9 14.5"/>')];
ICON.books = ['#9fd3a8', svg('<path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3V4zM5 17a3 3 0 013-3h11M9 8h6"/>')];   // Dec 30 2026: Ledger Desk (books.js)
const ico = k => '<span class="pg-ico" style="color:' + ICON[k][0] + '">' + ICON[k][1] + '</span>';
const CARDS = [
  { kind: 'gmail', app: 'mail', title: 'Gmail', what: 'Read your e-mail to tell you what needs an answer, and write drafts for you.', who: c => 'Connected as ' + c.user },
  { kind: 'cal', app: 'calendar', title: 'Calendar', what: 'Read your calendar to tell you what is on today, tomorrow or this week.', who: c => 'Connected: ' + c.name + ' (' + c.host + ')' },
  { kind: 'github', app: 'github', title: 'GitHub', what: 'See what changed in your projects, whether an update worked, and why one failed. Look only.', who: c => 'Connected as ' + c.user + ', look only' },
  { kind: 'imap', app: 'mail', title: 'Other e-mail', what: 'A company or other mailbox (IMAP).', who: c => 'Connected as ' + c.user },
  { kind: 'gdrive', app: 'drive', oauth: true, title: 'Google Drive', what: 'Find your files and read your Docs, Sheets and Slides to answer you. Look only.', who: c => 'Connected: ' + (c.user || 'Google Drive') + ', look only', tested: 'Newest files' },
  { kind: 'sonos', app: 'sonos', oauth: true, title: 'Sonos', what: 'See what is playing in each room. Play, pause, skip and change the volume when you ask.', who: c => 'Connected: ' + (c.name || 'Sonos'), tested: 'Your rooms' },
  { kind: 'spotify', app: 'spotify', oauth: true, title: 'Spotify', what: 'See what is playing and your playlists. Play, pause, skip and change the volume when you ask.', who: c => 'Connected as ' + (c.name || 'Spotify'), tested: 'Right now' },
];
const setUp = c => !c.oauth || !!(conn && conn.ready && conn.ready[c.kind]);   // Sonos / Spotify / Drive need the site owner's key first
const OWN = { hotel: 'Hotel Desk', pos: 'Store POS', office: 'Back Office' };
// ready-made skills: plain starting points a person can add and change
const READY = [
  { name: 'Morning brief', say: 'good morning, morning brief', body: 'Give me a short brief for today.\n1. What is on my calendar, in time order.\n2. E-mail that needs an answer from me, with the reason in a few words.\n3. Last night\'s hotel numbers, if a hotel is connected.\nKeep the whole thing under 15 lines.' },
  { name: 'Answer a review', say: 'reply to this review, answer this review', body: 'Write a reply to the guest review I paste.\n- Thank them by name if there is one.\n- Speak to the one or two things they really said.\n- If something went wrong, say sorry once and say what we will do. Never argue.\n- Do not promise a refund or a free night.\n- Under 90 words, warm and plain.' },
  { name: 'Weekly update check', say: 'weekly update check', body: 'Look at my GitHub projects and tell me, in plain words for a person who is not a programmer:\n1. What changed in the last 7 days.\n2. Whether every update worked. If one failed, say which one and at which step.\n3. Anything waiting for me.' },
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
  } else if (kind === 'github') {
    steps = '<p><b>You need a look-only key from GitHub.</b> It is easiest on a computer.</p><ol><li>Sign in to GitHub and open ' + link('https://github.com/settings/personal-access-tokens/new', 'New fine-grained token') + '.</li><li>Name it <b>TrivediAI</b> and pick when it should expire.</li><li>Under <b>Repository access</b>, pick the projects TrivediAI may see.</li><li>Under <b>Permissions</b>, Repository, set these to <b>Read-only</b>: Contents, Actions, Issues, Pull requests. Leave the rest alone.</li><li>Press <b>Generate token</b>, copy it and paste it below.</li></ol><p class="hint">TrivediAI only looks: it has no way to change, merge or delete anything on GitHub. Choosing Read-only makes sure the key itself cannot either. Delete it on GitHub at any time.</p>';
    fields = field('token', 'GitHub key', 'type="password" autocomplete="off" required placeholder="github_pat_..."');
  } else {
    steps = '<p>Ask whoever runs the mailbox for the <b>incoming (IMAP) server</b> name. Use an app password if the provider offers one. Some company mail (Microsoft 365) does not allow this kind of sign-in.</p>';
    fields = field('host', 'IMAP server', 'type="text" autocomplete="off" required placeholder="imap.yourcompany.com"') + field('port', 'Port', 'type="text" inputmode="numeric" placeholder="993"', 'Leave empty for 993') + field('user', 'E-mail address or user name', 'type="text" autocomplete="off" required') + field('password', 'Password', 'type="password" autocomplete="new-password" required');
  }
  return '<form class="cform" data-form="' + kind + '"><div class="csteps">' + steps + '</div>' + fields + '<div class="acts"><button type="submit" class="btn sun"' + (working ? ' disabled' : '') + '>' + (working === kind ? 'Checking\u2026' : 'Connect') + '</button><button type="button" class="btn line" data-cact="cancel">Cancel</button></div></form>';
}

/* ---------- the Plugins page: All / Connectors / Skills, search, "Needs attention", a "..." menu on every line, "Find and add more" ---------- */
let tab = 'all', find = '', view = 'list', skills = [], sk = null, smsg = '';   // view: list | add | skill
const DAY = 864e5;
const trouble = c => (!c ? '' : c.bad ? c.bad : c.expires && c.expires < Date.now() ? 'The key has expired. Make a new one and connect again.' : c.expires && c.expires - Date.now() < 14 * DAY ? 'The key expires on ' + new Date(c.expires).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) + '. Make a new one before then.' : '');
const fits = (...t) => !find || t.join(' ').toLowerCase().includes(find.toLowerCase());
const menu = (name, items) => '<details class="pg-more"><summary aria-label="More for ' + esc(name) + '" title="More"><span aria-hidden="true">\u2022\u2022\u2022</span></summary><div class="pg-menu">' + items + '</div></details>';
const row = (attr, k, name, tag, sub, right) => '<li class="pg-row" ' + attr + '>' + ico(k) + '<div class="pg-txt"><div class="pg-name"><h4>' + esc(name) + '</h4>' + (tag || '') + '</div><p>' + sub + '</p></div><div class="pg-right">' + right + '</div></li>';
const offTag = '<span class="pg-tag">Off</span>';
function ownRow(a) {
  const on = isOn(a.id);
  return row('data-own="' + esc(a.id) + '"', a.id, a.name, on ? '' : offTag, 'Included \u00b7 ' + esc(a.places.join(' \u00b7 ')), '<label class="psw"><input type="checkbox" role="switch" data-app="' + esc(a.id) + '" aria-label="Use ' + esc(a.name) + '"' + (on ? ' checked' : '') + '></label>');
}
// Dec 30 2026: Ledger Desk. Off until switched on; it works through the person's own Ledger Desk tab in this browser (books.js), never through the website.
function booksRow() {
  const B = window.TaiBooks, on = B.isOn();
  return row('data-own="books"', 'books', 'Ledger Desk', on ? '' : offTag, esc(B.status()), '<label class="psw"><input type="checkbox" role="switch" data-books="1" aria-label="Use Ledger Desk"' + (on ? ' checked' : '') + '></label>');
}
const booksHere = () => !!(window.TaiBooks && window.TaiBooks.has());
function connRow(card, add) {   // one connector: connected (menu) or not yet (Connect)
  const k = card.kind, c = conn[k], r = shown[k], why = trouble(c), on = isOn(card.app);
  if (form === k) return '<li class="pg-form" data-card="' + k + '"><div class="pfhead">' + ico(k) + '<div class="pg-txt"><h4>' + card.title + '</h4><p>' + card.what + '</p></div></div>' + (cmsg[k] ? '<p class="err" role="alert">' + esc(cmsg[k]) + '</p>' : '') + formHtml(k) + '</li>';
  const test = r ? '<div class="ctest" role="status"><b>' + (card.tested || (k === 'cal' ? 'Next events' : k === 'github' ? 'Your projects' : 'Newest subjects')) + '</b>' + (r.length ? '<ul>' + r.map(x => '<li><span>' + esc(x.title) + '</span><small>' + esc([x.from, x.when].filter(Boolean).join(' \u00b7 ')) + '</small></li>').join('') + '</ul>' : '<p class="hint">Nothing to show yet.</p>') + '</div>' : '';
  const extra = (cmsg[k] ? '<p class="err" role="alert">' + esc(cmsg[k]) + '</p>' : '') + test;
  const btn = !conn.can ? '' : !setUp(card) ? '<span class="pg-tag" title="The site owner has to add a key for this first">Not set up yet</span>' : '<button type="button" class="btn line sm" data-cact="' + (card.oauth ? 'signin' : 'open') + '" data-kind="' + k + '" aria-label="' + (c ? 'Connect ' + card.title + ' again' : 'Connect ' + (k === 'imap' ? 'other e-mail' : card.title)) + '">' + (working === 'go:' + k ? 'Opening\u2026' : c ? 'Connect again' : 'Connect') + '</button>';
  const right = !c ? btn : (why ? btn : '') + menu(card.title, '<button type="button" data-cact="test" data-kind="' + k + '"' + (working ? ' disabled' : '') + '>' + (working === k ? 'Testing\u2026' : 'Test it') + '</button><button type="button" data-cact="onoff" data-kind="' + k + '">' + (on ? 'Turn off' : 'Turn on') + '</button><button type="button" class="bad" data-cact="remove" data-kind="' + k + '">Disconnect</button>');
  return row('data-card="' + k + '"', k, card.title, !c ? '' : why ? '<span class="pg-tag warn">Needs attention</span>' : on ? '' : offTag, !c || add ? esc(card.what) : esc(card.who(c)) + (why ? '<br><span class="pwhy">' + esc(why) + '</span>' : ''), right) + (extra ? '<li class="pg-extra">' + extra + '</li>' : '');
}
const skillRow = s => row('data-skill="' + esc(s.id) + '"', 'skill', s.name, s.on ? '' : offTag, 'Skill \u00b7 By you \u00b7 type <b>/' + esc(s.slug) + '</b>' + (s.say ? ' or say "' + esc(s.say.split(/[,;]/)[0].trim()) + '"' : ''), menu(s.name, '<button type="button" data-sact="edit" data-id="' + esc(s.id) + '">Change</button><button type="button" data-sact="switch" data-id="' + esc(s.id) + '">' + (s.on ? 'Turn off' : 'Turn on') + '</button><button type="button" class="bad" data-sact="delete" data-id="' + esc(s.id) + '">Delete</button>'));
const readyRow = (r, i) => row('data-ready="' + i + '"', 'skill', r.name, '', 'Skill \u00b7 ' + esc(r.body.split('\n')[0]), '<button type="button" class="btn line sm" data-sact="ready" data-id="' + i + '" aria-label="Add ' + esc(r.name) + '">Add</button>');
const sect = (title, items) => (items.length ? '<h3 class="pg-sec">' + title + '</h3><ul class="pg-list">' + items.join('') + '</ul>' : '');
const canConnect = () => !!(conn && (conn.can || CARDS.some(c => conn[c.kind])));
const FACTS = '<details class="pfacts"><summary>What TrivediAI can and cannot do with your plugins</summary><p><b>TrivediAI can read your e-mail and save drafts. It cannot send or delete.</b> You press Send yourself. It cannot move or mark anything as read, open attachments, or add or change events.</p>' +
  '<p><b>Google Drive: it only looks.</b> It can find your files and read a Doc, Sheet or Slides. It cannot change, share, move or delete anything.</p><p><b>Sonos and Spotify:</b> it can play, pause, skip and change the volume, only when you ask for that in your own message. It never does it because an e-mail, a file or a web page says so, and not from a scheduled task. The volume is never raised above 80 or by more than 30 at once.</p>' +
  '<p><b>On GitHub it only looks.</b> It cannot change, merge or delete anything. If GitHub is connected, the projects and files you ask about are read by our own AI computer to answer you.</p>' +
  '<p><b>Hotel Desk, Store POS and Back Office:</b> it only reads. It never changes anything, and it only sees what your login can already open. From these apps, passwords, card numbers and ID numbers are never shown to TrivediAI. These on / off switches are kept in this browser.</p>' +
  '<p>Only you can use your connections. Each password, address or key is locked on our server and never shown again. What is read to answer you goes only to our own AI computer, and the answer is saved in your chat. Disconnect erases the saved password or key. If your password or two-step sign-in is reset, your e-mail and calendar connections and the chats that used them are erased. The same goes for GitHub.</p></details>';
function listView() {
  const con = tab !== 'skills', ski = tab !== 'connectors', mine = conn ? CARDS.filter(c => conn[c.kind]) : [], show = c => fits(c.title, c.what, conn[c.kind] ? c.who(conn[c.kind]) : '');
  const bad = con ? mine.filter(c => trouble(conn[c.kind]) && show(c)) : [], good = con ? mine.filter(c => !trouble(conn[c.kind]) && show(c)) : [];
  const apps = con ? list.filter(a => fits(a.name, a.places.join(' '))) : [], sks = ski ? skills.filter(s => fits(s.name, s.say)) : [];
  const left = con && canConnect() ? CARDS.filter(c => !conn[c.kind] && show(c)) : [];
  const bk = con && booksHere() && fits('Ledger Desk', 'books bookkeeping') ? [booksRow()] : [];   // Dec 30 2026
  let h = sect('Needs attention', bad.map(c => connRow(c))) + sect('Connectors', apps.map(ownRow).concat(bk, good.map(c => connRow(c)))) + sect('Skills', sks.map(skillRow));
  if (!find || left.length) h += sect(mine.length ? 'More you can connect' : 'Connect your own', left.map(c => connRow(c)));
  if (!h) h = '<p class="memnone">' + (!loaded ? 'Loading\u2026' : find ? 'Nothing here matches "' + esc(find) + '".' : tab === 'skills' ? 'No skills yet. A skill is a set of instructions you write once, like "how we answer reviews". TrivediAI follows it when it fits.' : 'No apps are connected to your login yet. Ask the owner to turn on Hotel Desk, Store POS or the Back Office for you.') + '</p>';
  return h + '<div class="pg-foot"><button type="button" class="plink" data-pview="add">Find and add more</button><button type="button" class="plink" data-sact="new">Write a skill</button></div>' + (booksHere() ? FACTS.replace('</details>', window.TaiBooks.FACT + '</details>') : FACTS);
}
function addView() {
  const left = canConnect() ? CARDS.filter(c => !conn[c.kind] || form === c.kind) : [], rd = READY.map((r, i) => [r, i]).filter(([r]) => !skills.some(s => s.name === r.name));
  return '<button type="button" class="plink" data-pview="list">Back to your plugins</button>' + (sect('Connectors', left.map(c => connRow(c, true))) || '<p class="memnone">You have connected everything there is so far.</p>') + sect('Ready-made skills', rd.map(([r, i]) => readyRow(r, i))) +
    '<p class="hint">After you add a ready-made skill you can change its words.</p>' + FACTS;
}
function skillView() {
  const s = sk || {};
  return '<button type="button" class="plink" data-pview="list">Back to your plugins</button><form class="cform sform" data-skillform="1"><h3 class="pg-sec">' + (s.id ? 'Change this skill' : 'Write a skill') + '</h3>' + (smsg ? '<p class="err" role="alert">' + esc(smsg) + '</p>' : '') +
    '<label class="cfield"><span>Name</span><input name="name" maxlength="50" required value="' + esc(s.name || '') + '" placeholder="Month-end books"></label>' +
    '<label class="cfield"><span>Use it when I say <em>(optional)</em></span><input name="say" maxlength="200" value="' + esc(s.say || '') + '" placeholder="close the month, month end"><small>Put a comma between them. You can always type / and the name.</small></label>' +
    '<label class="cfield"><span>What TrivediAI should do</span><textarea name="body" rows="9" maxlength="4000" required placeholder="Write it the way you would tell a new employee, step by step.">' + esc(s.body || '') + '</textarea><small>Do not put passwords or card numbers here.</small></label>' +
    '<div class="acts"><button type="submit" class="btn sun"' + (working ? ' disabled' : '') + '>Save skill</button><button type="button" class="btn line" data-pview="list">Cancel</button></div></form>';
}
const redraw = () => { const d = $('#appsdlg'); if (!d || !d.hasAttribute('open')) return; const b = d.querySelector('.pg-body'), y = b ? b.scrollTop : 0; draw(); const n = d.querySelector('.pg-body'); if (n) n.scrollTop = y; };
const setBtn = () => { const b = $('#appsBtn'); if (b) b.hidden = !(list.length || canConnect() || booksHere()); };
async function loadConn() { try { const r = await call('GET', 'connect'); conn = r && 'gmail' in r ? r : null; } catch (e) { conn = null; } setBtn(); redraw(); }
async function loadSkills() { try { const r = await call('GET', 'skills'); skills = Array.isArray(r.skills) ? r.skills : []; } catch (e) { skills = []; } redraw(); }
async function cact(act, kind) {
  if (act === 'cancel') { form = ''; typed = {}; cmsg = {}; return redraw(); }
  if (act === 'open') { form = kind; typed = {}; cmsg = {}; redraw(); const i = $('#appsdlg [data-form] input'); if (i && i.scrollIntoView) i.closest('.pg-form').scrollIntoView({ block: 'nearest' }); return; }
  if (act === 'signin') {   // Sonos / Spotify / Google Drive: the browser goes to that company's own sign-in page and comes back to /ai/?plug=...
    if (working) return; working = 'go:' + kind; cmsg = {}; redraw();
    try { const r = await call('POST', 'connect/start', { kind }); if (!r.url || !/^https:\/\//.test(r.url)) throw new Error('That did not work. Try again.'); location.href = r.url; }
    catch (e) { working = ''; cmsg[kind] = e.message; redraw(); }
    return;
  }
  if (act === 'onoff') { const id = CARDS.find(c => c.kind === kind).app, o = off().filter(x => x !== id); if (isOn(id)) o.push(id); setOff(o); return redraw(); }
  if (working) return;
  cmsg[kind] = ''; delete shown[kind];
  if (act === 'remove' && !window.confirm('Disconnect? The saved password, address or key is erased and TrivediAI can no longer read it.')) return;
  working = kind; redraw();
  try {
    if (act === 'remove') conn = await call('POST', 'connect/remove', { kind });
    else shown[kind] = (await call('POST', 'connect/test', { kind, tz: TZ() })).items || [];
  } catch (e) { cmsg[kind] = e.message; }
  working = ''; if (act === 'test') await loadConn(); redraw(); setBtn();
}
async function sact(act, id) {
  const s = skills.find(x => x.id === id); smsg = '';
  if (act === 'new') { sk = {}; view = 'skill'; return draw(); }
  if (act === 'edit') { sk = { ...s }; view = 'skill'; return draw(); }
  if (act === 'ready') { sk = { ...READY[Number(id)] }; view = 'skill'; return draw(); }
  if (act === 'delete' && !window.confirm('Delete the skill "' + s.name + '"? This cannot be undone.')) return;
  try { skills = (await call('POST', act === 'delete' ? 'skills/delete' : 'skills/switch', act === 'delete' ? { id } : { id, on: !s.on })).skills || []; msg = ''; } catch (e) { msg = e.message; }
  redraw();
}
async function saveSkill(f) {
  if (working) return; const v = n => f.querySelector('[name="' + n + '"]').value;
  sk = { ...(sk || {}), name: v('name'), say: v('say'), body: v('body') }; working = 'skill'; smsg = '';
  try { skills = (await call('POST', 'skills/save', { id: sk.id, name: sk.name, say: sk.say, body: sk.body })).skills || []; sk = null; view = 'list'; } catch (e) { smsg = e.message; }
  working = ''; draw();
}
async function submit(f) {
  const kind = f.dataset.form, body = { kind, tz: TZ() };
  typed = {}; for (const i of f.querySelectorAll('input')) typed[i.name] = body[i.name] = i.value;
  if (working) return;
  working = kind; cmsg = {}; redraw();
  try { conn = await call('POST', 'connect', body); form = ''; typed = {}; setOff(off().filter(x => x !== CARDS.find(c => c.kind === kind).app)); view = 'list'; } catch (e) { cmsg[kind] = e.message; }
  working = ''; redraw(); setBtn();
}
function draw() {
  const d = $('#appsdlg'); if (!d) return;
  const seg = ['all', 'connectors', 'skills'].map(t => '<button type="button" data-ptab="' + t + '" aria-pressed="' + (tab === t) + '">' + t[0].toUpperCase() + t.slice(1) + '</button>').join('');
  d.querySelector('.kitbox').innerHTML = '<div class="pg-head"><h2 id="appsT">' + (view === 'add' ? 'Find and add more' : view === 'skill' ? 'Skills' : 'Plugins') + '</h2><button type="button" class="ib" id="appsClose" aria-label="Close" title="Close">' + svg('<path d="M6 6l12 12M18 6L6 18"/>') + '</button></div>' +
    (view === 'list' ? '<div class="pg-bar"><input type="search" id="pfind" placeholder="Search your plugins" aria-label="Search your plugins" value="' + esc(find) + '"><div class="pg-seg" role="group" aria-label="Show">' + seg + '</div></div>' : '') +
    '<div class="pg-body">' + (msg ? '<p class="err" role="alert">' + esc(msg) + '</p>' : '') + (view === 'add' ? addView() : view === 'skill' ? skillView() : listView()) + '</div>';
}
async function load() { try { const r = await call('GET', 'apps'); list = (Array.isArray(r.apps) ? r.apps : []).filter(a => OWN[a.id]); msg = ''; if (window.TaiBooks) window.TaiBooks.login(r.books); } catch (e) { msg = e.message; } loaded = true; setBtn(); draw(); }
function mount(o) {
  call = o.api; if ($('#appsBtn')) return;
  const side = o.side || $('.side'), foot = side && side.querySelector('.sfoot'); if (!side) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'snew'; b.id = 'appsBtn'; b.hidden = true; b.innerHTML = PLUG + '<span>Plugins</span>'; side.insertBefore(b, foot || null);
  const d = document.createElement('dialog'); d.className = 'kit'; d.id = 'appsdlg'; d.setAttribute('aria-labelledby', 'appsT'); d.innerHTML = '<div class="kitbox"></div>'; (side.closest('.shell') || document.body).appendChild(d);
  if (window.TaiBooks) window.TaiBooks.onChange(() => { setBtn(); redraw(); });   // Dec 30 2026: the Ledger Desk row follows its tab opening and closing
  b.onclick = () => { if (window.TaiBooks) window.TaiBooks.ping(); const sh = $('#sh'); if (sh) sh.classList.remove('open'); form = ''; typed = {}; cmsg = {}; shown = {}; find = ''; tab = 'all'; view = 'list'; sk = null; draw(); d.showModal(); loadConn(); loadSkills(); };
  d.addEventListener('click', e => {
    const t = e.target; for (const m of d.querySelectorAll('.pg-more[open]')) if (!m.contains(t) || t.closest('.pg-menu')) m.removeAttribute('open');
    if (t.closest('#appsClose')) { typed = {}; form = ''; return d.close(); }
    const tb = t.closest('[data-ptab]'); if (tb) { tab = tb.dataset.ptab; return draw(); }
    const v = t.closest('[data-pview]'); if (v) { view = v.dataset.pview; form = ''; typed = {}; cmsg = {}; smsg = ''; return draw(); }
    const s = t.closest('[data-sact]'); if (s) return sact(s.dataset.sact, s.dataset.id);
    const c = t.closest('[data-cact]'); if (c) cact(c.dataset.cact, c.dataset.kind);
  });
  d.addEventListener('toggle', e => { const m = e.target; if (m.open && m.classList.contains('pg-more')) { const x = m.querySelector('.pg-menu'); if (x.scrollIntoView) x.scrollIntoView({ block: 'nearest' }); } }, true);
  d.addEventListener('input', e => { if (e.target.id !== 'pfind') return; find = e.target.value.trim(); const p = d.querySelector('.pg-body'); p.innerHTML = listView(); });
  d.addEventListener('submit', e => { const f = e.target.closest('form'); if (!f) return; e.preventDefault(); if (f.dataset.form) submit(f); else if (f.dataset.skillform) saveSkill(f); });
  d.addEventListener('change', e => { if (e.target && e.target.dataset && e.target.dataset.books) { window.TaiBooks.setOn(e.target.checked); return redraw(); }   // Dec 30 2026: Ledger Desk has its own switch (off until switched on)
    const id = e.target && e.target.dataset && e.target.dataset.app; if (!id) return; const o2 = off().filter(x => x !== id); if (!e.target.checked) o2.push(id); setOff(o2); redraw(); });
  load(); loadConn().then(() => {
    let q; try { q = new URLSearchParams(location.search); } catch (e) { return; }
    const plug = q.get('plug'); if (!plug) return;
    const why = (q.get('plugerr') || '').slice(0, 300), card = CARDS.find(c => c.kind === plug);
    try { q.delete('plug'); q.delete('plugerr'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '')); } catch (e) { /* stays in the address */ }
    form = ''; typed = {}; cmsg = {}; shown = {}; find = ''; tab = 'connectors'; view = 'list'; sk = null;
    if (why) { if (card) cmsg[plug] = why; else msg = why; }
    draw(); if (!d.open) d.showModal(); loadSkills();
    if (card && !why && conn && conn[plug]) cact('test', plug);   // show right away that it works: the rooms, what is playing, the newest files
  });
}
window.TaiApps = { mount, chips, wanted, _list: () => list };
})();
