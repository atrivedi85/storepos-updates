/* TrivediAI on a phone: the same layout as the new Android app (Dec 30 2026, owner: "keep the all-in-one app on Play and give the
   website's TrivediAI screen the same new look"). Four tabs at the bottom (Chat, Projects, Code, Settings), a Projects page, a Settings
   page, a quieter menu, and a + sheet with Camera / Photos / Files, the two switches, the voice language and the model.
   Only on a phone-size screen (html.ph, set by app.js). On a computer or a tablet nothing here shows.
   app.js calls window.TaiLook.mount(ctx) once at the end of shell(); everything it needs comes in ctx, nothing is read from the server here.
   The pure parts (greeting, counting, the rows) are in TaiLook._ for the test. */
(() => {
'use strict';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = s => document.querySelector(s);
const sv = d => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
const IC = {
  chat: sv('<path d="M5 5h14a1 1 0 011 1v10a1 1 0 01-1 1H10l-5 4V6a1 1 0 011-1z"/>'),
  folder: sv('<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>'),
  code: sv('<path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/>'),
  gear: sv('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3h.1a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8v.1a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>'),
  gauge: sv('<path d="M4 16a8 8 0 1116 0"/><path d="M12 16l4-5"/>'),
  clock: sv('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  grid: sv('<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M17 14v6M14 17h6"/>'),
  brain: sv('<path d="M12 5a3 3 0 00-6 0 3 3 0 00-2 5 3 3 0 001 5 3 3 0 006 1zM12 5a3 3 0 016 0 3 3 0 012 5 3 3 0 01-1 5 3 3 0 01-6 1z"/>'),
  plug: sv('<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 01-10 0zM12 16v5"/>'),
  palette: sv('<path d="M12 3a9 9 0 100 18c1.5 0 2-1 2-2s-.5-1.5-.5-2.5S14.5 15 16 15h2a3 3 0 003-3c0-5-4-9-9-9z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>'),
  spell: sv('<path d="M4 15l4-10 4 10M5.5 12h5M14 16l3 3 5-6"/>'),
  globe: sv('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>'),
  spark: sv('<path d="M11 4l1.8 4.7L17.5 10.5l-4.7 1.8L11 17l-1.8-4.7L4.5 10.5l4.7-1.8zM18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>'),
  cam: sv('<path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13" r="3.5"/>'),
  image: sv('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 18"/><circle cx="15" cy="9" r="1.3"/>'),
  clip: sv('<path d="M16 7v9a4 4 0 01-8 0V6a2.5 2.5 0 015 0v9a1 1 0 01-2 0V7"/>'),
  film: sv('<rect x="3" y="6" width="18" height="13" rx="1.5"/><path d="M3 10h18M7 6l2 4M12 6l2 4M17 6l2 4"/>'),
  page: sv('<path d="M7 3h7l5 5v12a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'),
  pen: sv('<path d="M4 20l1-4L16 5l3 3L8 19z"/>'),
  plus: sv('<path d="M12 5v14M5 12h14"/>'),
  next: sv('<path d="M9 6l6 6-6 6"/>'),
  newfolder: sv('<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M12 11v5M9.5 13.5h5"/>'),
  more: sv('<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>'),
  person: sv('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>'),
};
const TABS = [['chat', 'Chat', IC.chat], ['projects', 'Projects', IC.folder], ['code', 'Code', IC.code], ['settings', 'Settings', IC.gear]];
const LANGS = { 'en-US': 'English', 'gu-IN': 'Gujarati', 'hi-IN': 'Hindi' };

// ----- pure parts -----
const greeting = (name, hour) => (hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening') + (name ? ', ' + name : '');
const titleOf = c => (c.msgs ? (c.msgs.find(m => m.role === 'user') || {}).content : c.title) || 'New chat';
function projectCards(projects, chats) {   // every project with its chats, newest chat first
  return (projects || []).map(p => { const rows = (chats || []).filter(c => c.proj === p.id).sort((a, b) => (b.upd || 0) - (a.upd || 0)); return { id: p.id, name: p.name, count: rows.length, chats: rows.map(c => ({ id: c.id, title: String(titleOf(c)).slice(0, 120) })) }; });
}
const running = tasks => (tasks || []).filter(t => !t.paused && !t.finished).length;
const tabFromUrl = search => { const m = /[?&]tab=(projects|settings)(&|$)/.exec(search || ''); return m ? m[1] : 'chat'; };

// ----- the page parts -----
let C = null, tab = 'chat';
const phone = () => document.documentElement.classList.contains('ph');
// ----- inside the all-in-one "Trivedi" app (Dec 30 2026) -----
// The app laid its own slim "Apps" row over the bottom of the page, under these tabs: two bars. A newer app gives the page two calls:
// window.trivediApp.showApps() opens the app's list of apps, and window.trivediApp.pageTabs(true / false) tells the app these tabs are showing
// (it then shows no row of its own and sets --app-bottom-inset to 0). Only when the page is inside the app AND both calls are there does the
// "Apps" button show at the end of the tabs. An older app has neither call: no button here, nothing is told, and it keeps its own row.
const DOTS = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">' + [5, 12, 19].map(y => [5, 12, 19].map(x => '<circle cx="' + x + '" cy="' + y + '" r="1.9"/>').join('')).join('') + '</svg>';
const appBridge = () => { const a = window.trivediApp; return document.documentElement.classList.contains('inapp') && a && typeof a.showApps === 'function' && typeof a.pageTabs === 'function' ? a : null; };
let toldTabs = null;
function tellApp() {
  const a = appBridge(); if (!a) return;
  const on = phone() && !!$('#lktabs .lkapps'); if (on === toldTabs) return;
  toldTabs = on; try { a.pageTabs(on); } catch (e) { toldTabs = null; }
}
const row = (attr, icon, name, line, end) => '<button type="button" class="lkrow" ' + attr + '><i aria-hidden="true">' + icon + '</i><span><b>' + esc(name) + '</b>' + (line ? '<small>' + esc(line) + '</small>' : '') + '</span>' + (end || '') + '</button>';
const sw = (id, icon, name) => { const el = $('#' + id); return el ? '<label class="lkrow lksw"><i aria-hidden="true">' + icon + '</i><span><b>' + esc(name) + '</b></span><input type="checkbox" role="switch" data-lksw="' + id + '"' + (el.checked ? ' checked' : '') + '><em aria-hidden="true"></em></label>' : ''; };
const langRow = () => { const ml = $('#micLang'); return ml && !ml.hidden ? '<label class="lkrow lksel"><i aria-hidden="true">' + IC.globe + '</i><span><b>Voice language</b><small>' + esc(LANGS[ml.value] || 'English') + '</small></span><select data-lklang aria-label="Voice language">' + Object.keys(LANGS).map(k => '<option value="' + k + '"' + (k === ml.value ? ' selected' : '') + '>' + LANGS[k] + '</option>').join('') + '</select></label>' : ''; };
const macWord = () => { const b = document.querySelector('#gchip .gword b'); return b ? b.textContent : ''; };
const macLine = () => { const st = C.state().ST || {}; return st.online && st.ready !== false ? 'Mac connected' : 'Mac not connected'; };

function drawTabs() {
  const n = $('#lktabs'); if (!n) return;
  n.querySelectorAll('[data-lktab]').forEach(b => { const on = b.dataset.lktab === tab; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const sh = $('#sh'); if (sh) { sh.classList.toggle('lk-projects', tab === 'projects'); sh.classList.toggle('lk-settings', tab === 'settings'); }
  $('#lkProj').hidden = tab !== 'projects'; $('#lkSet').hidden = tab !== 'settings';
}
function drawProjects() {
  const el = $('#lkProjBody'); if (!el || tab !== 'projects') return; const s = C.state(), cards = projectCards(s.projects, s.chats);
  el.innerHTML = cards.map(p => '<section class="lkcard"><div class="lkhead"><i aria-hidden="true">' + IC.folder + '</i><span><b>' + esc(p.name) + '</b><small>' + (p.count === 1 ? '1 chat' : p.count + ' chats') + '</small></span>' +
    '<button type="button" class="lkib" data-lkedit="' + esc(p.id) + '" aria-label="Edit project ' + esc(p.name) + '">' + IC.pen + '</button><button type="button" class="lkib" data-lknew="' + esc(p.id) + '" aria-label="New chat in ' + esc(p.name) + '">' + IC.plus + '</button></div>' +
    p.chats.map(c => '<button type="button" class="lkchat" data-lkopen="' + esc(c.id) + '">' + esc(c.title) + '</button>').join('') + '</section>').join('') ||
    '<p class="lkempty">Keep chats about one thing together, with notes the AI reads in every chat. Press the folder button at the top to make your first project.</p>';
}
function drawSettings() {
  const el = $('#lkSetBody'); if (!el || tab !== 'settings') return; const s = C.state(), st = s.ST || {}, n = running(s.tasks), name = st.name || '', mw = macWord();
  let h = '<div class="lkme"><i aria-hidden="true">' + esc((name.trim()[0] || 'T').toUpperCase()) + '</i><span><b>' + esc(name) + '</b><small><u class="lkdot' + (st.online && st.ready !== false ? '' : ' off') + '"></u>' + macLine() + '</small></span></div>';
  if ($('#gchip') && !$('#gchip').hidden) h += row('data-lkgo="gauge"', IC.gauge, 'How busy is the Mac', mw || 'Free, busy or full');
  h += row('data-lkgo="sched"', IC.clock, 'Scheduled', n ? n + ' running' : 'Tasks the AI does for you at a set time');
  if (st.build && st.build.allowed) h += '<a class="lkrow" href="/ai/mycode/"><i aria-hidden="true">' + IC.grid + '</i><span><b>My code</b><small>Apps and games the AI built for you</small></span></a>';
  if ($('#memBtn') && !$('#memBtn').hidden) h += row('data-lkgo="mem"', IC.brain, 'Memory', 'What TrivediAI remembers about you');
  if ($('#appsBtn') && !$('#appsBtn').hidden) h += row('data-lkgo="apps"', IC.plug, 'Your apps', 'Which of your apps the AI may look in');
  if ($('#kitBtn')) h += row('data-lkgo="kit"', IC.palette, 'Brand kit', 'Your logo, colors and ending card for ads');
  h += '<hr>' + sw('spellOn', IC.spell, 'Fix spelling as I type') + sw('showCode', IC.code, 'Show code in answers') + langRow();
  const web = !document.documentElement.classList.contains('inapp');
  if (st.admin || web) h += '<hr>';
  if (st.admin) h += row('data-lkgo="more"', IC.more, 'More settings (only you)', 'Code mode, reported answers');
  if (web) h += '<a class="lkrow" href="/account"><i aria-hidden="true">' + IC.person + '</i><span><b>My account</b><small>Your name, password and sign out</small></span></a>';
  el.innerHTML = h + '<p class="lkfine">To report an answer, press the three dots under it.</p>';
}
function go(t) {   // true when the page moved to that tab (only on a phone)
  if (!C || !phone() || !$('#lktabs')) return false;
  if (t === 'code') { location.href = '/ai/mycode/'; return true; }
  if (!TABS.some(x => x[0] === t)) return false;
  document.querySelectorAll('dialog[open]').forEach(d => d.close()); C.drawer(false);
  tab = t; drawTabs(); drawProjects(); drawSettings();
  if (t !== 'chat') { const q = $('#q'); if (q) q.blur(); const pg = $(t === 'projects' ? '#lkProj' : '#lkSet'); pg.scrollTop = 0; }
  return true;
}
const back = () => (tab !== 'chat' && phone() ? go('chat') : false);   // for the app's Back button
function refresh() { if (!C) return; if (!phone() && tab !== 'chat') { tab = 'chat'; drawTabs(); } drawProjects(); drawSettings(); drawSide(); tellApp(); }
function drawSide() {   // the menu's Projects row shows how many there are
  const b = $('#lkSideProj b'); if (b) { const n = (C.state().projects || []).length; b.textContent = n ? String(n) : ''; }
  const m = $('#lkSideMac'); if (m) m.textContent = macLine();
}
function pageClick(e) {
  const t = e.target.closest('[data-lkgo],[data-lkedit],[data-lknew],[data-lkopen],[data-lknewproj]'); if (!t) return;
  if (t.dataset.lknewproj !== undefined) return C.editProj(null);
  if (t.dataset.lkedit) return C.editProj(C.state().projects.find(p => p.id === t.dataset.lkedit));
  if (t.dataset.lknew) { if (C.newIn(t.dataset.lknew)) go('chat'); return; }
  if (t.dataset.lkopen) { if (C.openId(t.dataset.lkopen)) go('chat'); return; }
  const what = t.dataset.lkgo, press = id => { const b = $(id); if (b) b.click(); };
  if (what === 'gauge') { go('chat'); setTimeout(() => press('#gchip'), 0); }   // the gauge's window hangs from the chat's top bar, so it opens there
  else if (what === 'sched') press('#schBtn'); else if (what === 'mem') press('#memBtn'); else if (what === 'apps') press('#appsBtn'); else if (what === 'kit') press('#kitBtn');
  else if (what === 'more') C.oldSettings();
}
function pageChange(e) {
  const s = e.target.closest('[data-lksw]'); if (s) { const real = $('#' + s.dataset.lksw); if (real && real.checked !== s.checked) real.click(); return; }
  const l = e.target.closest('[data-lklang]'); if (l) { const ml = $('#micLang'); if (ml) { ml.value = l.value; ml.dispatchEvent(new Event('change')); } const sm = l.closest('.lkrow').querySelector('small'); if (sm) sm.textContent = LANGS[l.value] || ''; }
}
// The + sheet: app.js fills #tlist with its rows, then calls this. Camera / Photos / Files go on top as three tiles, the switches,
// the voice language and the model go under the rows.
function tools(list) {
  if (!C || !phone() || !list) return;
  list.querySelectorAll('[data-tl]').forEach(b => b.remove());
  const tiles = '<div class="lktiles"><button type="button" data-lkpick="cam">' + IC.cam + '<span>Camera</span></button><button type="button" data-lkpick="photos">' + IC.image + '<span>Photos</span></button><button type="button" data-lkpick="files">' + IC.clip + '<span>Files</span></button></div>';
  const st = C.state().ST || {}, model = $('#model') && $('#model').value ? C.modelLabel($('#model').value) : 'Not connected', mw = macWord();
  list.insertAdjacentHTML('afterbegin', tiles);
  list.insertAdjacentHTML('beforeend', '<div class="lkmore">' + sw('spellOn', IC.spell, 'Fix spelling as I type') + sw('showCode', IC.code, 'Show code in answers') + langRow() +
    ((st.models || []).length ? row('data-lkpick="model"', IC.spark, 'Model', model + (mw ? ' · Mac: ' + mw : ''), IC.next) : '') + '</div>');
}
function toolsClick(e) {
  const b = e.target.closest('[data-lkpick]'); if (!b) return; const k = b.dataset.lkpick, dlg = $('#tools');
  if (dlg && dlg.open) dlg.close();
  if (k === 'model') return C.openModels();
  if (k === 'cam') { const c = $('#cam'); if (c) c.click(); return; }
  const f = $('#file'); if (!f) return;
  if (k === 'photos') f.setAttribute('accept', 'image/*,video/*'); else f.removeAttribute('accept');
  f.click();
}
function mount(ctx) {
  if (C || !ctx || !$('.main') || !$('#side')) return; C = ctx;
  const main = $('.main');
  main.insertAdjacentHTML('beforeend',
    '<section class="lkpage" id="lkProj" aria-labelledby="lkProjT" hidden><header><h2 id="lkProjT">Projects</h2><button type="button" class="lkib" data-lknewproj aria-label="New project">' + IC.newfolder + '</button></header><div id="lkProjBody"></div></section>' +
    '<section class="lkpage" id="lkSet" aria-labelledby="lkSetT" hidden><header><h2 id="lkSetT">Settings</h2></header><div id="lkSetBody"></div></section>' +
    '<nav class="lktabs' + (appBridge() ? ' hasapps' : '') + '" id="lktabs" aria-label="TrivediAI">' + TABS.filter(t => t[0] !== 'code' || ((ctx.state().ST || {}).build || {}).allowed).map(t => '<button type="button" data-lktab="' + t[0] + '" aria-label="' + t[1] + '" title="' + t[1] + '">' + t[2] + '</button>').join('') +
    (appBridge() ? '<button type="button" class="lkapps" data-lkapps aria-label="Apps: go to another app" title="Apps">' + DOTS + '<span>Apps</span></button>' : '') + '</nav>');
  $('#lktabs').addEventListener('click', e => {
    if (e.target.closest('[data-lkapps]')) { const a = appBridge(); if (a) { try { a.showApps(); } catch (x) { /* the app is closing */ } } return; }
    const b = e.target.closest('[data-lktab]'); if (b) go(b.dataset.lktab); });
  if (appBridge() && window.MutationObserver) new MutationObserver(tellApp).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });   // "ph" comes and goes with the window's size
  for (const id of ['#lkProj', '#lkSet']) { $(id).addEventListener('click', pageClick); $(id).addEventListener('change', pageChange); }
  const tl = $('#tlist'); if (tl) { tl.addEventListener('click', toolsClick); tl.addEventListener('change', pageChange); }
  // the menu: Projects and My code rows under Scheduled, and the Mac line under the name
  const sch = $('#schBtn');
  if (sch) sch.insertAdjacentHTML('beforebegin', '<button type="button" class="snew lkside" id="lkSideProj">' + IC.folder + '<span>Projects</span><b class="sbadge"></b></button>' +
    (((ctx.state().ST || {}).build || {}).allowed ? '<a class="snew lkside" id="lkSideCode" href="/ai/mycode/">' + IC.grid + '<span>My code</span></a>' : ''));
  if ($('#lkSideProj')) $('#lkSideProj').onclick = () => go('projects');
  const me = $('#setBtn small'); if (me) me.insertAdjacentHTML('afterend', '<small class="lkmac"><u class="lkdot"></u><span id="lkSideMac"></span></small>');
  // what changes while the page is open: the lists (app.js redraws #projs and #chats) and the Mac's word
  const mo = new MutationObserver(() => { clearTimeout(mo.t); mo.t = setTimeout(refresh, 60); });
  for (const id of ['#projs', '#chats', '#stat', '#schCnt']) if ($(id)) mo.observe($(id), { childList: true, subtree: true, characterData: true });
  const mq = window.matchMedia && window.matchMedia('(max-width:600px)'); if (mq && mq.addEventListener) mq.addEventListener('change', () => setTimeout(refresh, 0));
  tab = phone() ? tabFromUrl(location.search) : 'chat';
  if (tab !== 'chat') { try { history.replaceState(null, '', location.pathname + (document.documentElement.classList.contains('inapp') ? '?inapp=1' : '')); } catch (e) { /* stays in the address */ } }
  drawTabs(); refresh();
}
window.TaiLook = { mount, go, back, tools, refresh, tab: () => tab, _: { greeting, projectCards, running, tabFromUrl } };
})();
