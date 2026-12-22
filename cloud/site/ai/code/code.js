/* TrivediAI Code page (trivedipos.com/ai/code, Dec 16 2026): the site owner's code changes, kept apart from the regular chats.
   Looks like the Claude desktop app (owner, Dec 16 2026): dark; projects in the sidebar with their chats inside; one chat keeps going;
   the message box stays at the bottom (it is never redrawn, so what he types never goes away).
   Server: cloud/src/ai.js (/api/tai/code*). The Mac (home/agent/code_agent.py) works on one change at a time, each on its own
   branch; several can be asked for at once and wait their turn. Nothing goes live until the owner presses "Make it live". */
(function () {
'use strict';
const $ = s => document.querySelector(s), app = $('#app');
// Phones and the owner's apps (Dec 21 2026): the same look and the same rules as the chat page (../app.js).
const ROOT = document.documentElement;
const INAPP = (() => { try { if (/[?&]inapp=1(&|$)/.test(location.search)) { sessionStorage.setItem('tai.inapp', '1'); return true; } if (sessionStorage.getItem('tai.inapp') === '1') return true; } catch (e) { /* private mode */ } return !!window.trivediApp || /\bTrivediApp\b/.test(navigator.userAgent || ''); })();
const PHONE_Q = window.matchMedia ? window.matchMedia('(max-width: 600px)') : null;
const phone = () => !!(PHONE_Q && PHONE_Q.matches);
const pageClasses = () => { ROOT.classList.toggle('inapp', INAPP); ROOT.classList.toggle('ph', phone()); };
pageClasses();
function fit() {   // the keyboard: the page takes exactly the part of the screen that can be seen
  const vv = window.visualViewport; if (!vv || vv.scale > 1.05) return;
  if (phone()) { ROOT.style.setProperty('--vvh', Math.round(vv.height) + 'px'); ROOT.style.setProperty('--vvt', Math.round(vv.offsetTop) + 'px'); }
  else { ROOT.style.removeProperty('--vvh'); ROOT.style.removeProperty('--vvt'); }
}
function drawer(open) {
  const sh = $('#sh'); if (!sh) return;
  sh.classList.toggle('open', !!open); $('#menu').setAttribute('aria-expanded', String(!!open));
  $('.side').inert = !!(window.matchMedia && window.matchMedia('(max-width: 860px)').matches) && !open;   // a closed drawer is not reachable
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"/></svg>';
const I = {   // small line icons
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 118 8H4l2.3-2.6A8 8 0 014 12z"/></svg>',
  folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>',
  caret: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
  img: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg>',
  cam: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  clip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l8.6-8.6a3.7 3.7 0 015.2 5.2l-8.6 8.6a1.8 1.8 0 01-2.6-2.6l8-8"/></svg>',
};
let ST = null, list = [], pick = null, job = null, timer = null, shots = [], docs = [], newProject = '', closed = {};   // shots/docs: what goes with the next message
const PIECE = 4 * 1024 * 1024, PIC = /\.(jpe?g|png|heic|heif|webp|gif|bmp|tiff?)$/i;
try { closed = JSON.parse(localStorage.getItem('tai.code.closed') || '{}') || {}; } catch (e) { /* none */ }

async function api(method, path, body) {
  const r = await fetch('/api/tai/' + path, { method, credentials: 'same-origin', headers: body !== undefined ? { 'x-ld': '1', 'content-type': 'application/json' } : { 'x-ld': '1' }, body: body !== undefined ? JSON.stringify(body) : undefined });
  let d = {}; try { d = await r.json(); } catch (e) { /* not JSON */ }
  if (!r.ok || d.error) { const e = new Error(d.error || ('Error ' + r.status)); e.status = r.status; throw e; }
  return d;
}
const mmss = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const when = t => { if (!t) return ''; const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };
const busy = j => !!j && (['new', 'waiting', 'working'].includes(j.state) || j.live === 'working');
const locked = j => !!j && (['waiting', 'working'].includes(j.state) || j.live === 'working');   // "Sending" (files that never arrived) can still be deleted
function status(c) {
  if (c.state === 'waiting') return ['work', 'Waiting'];
  if (c.state === 'new') return ['work', 'Sending'];
  if (c.state === 'working') return ['work', 'Working'];
  if (c.state === 'review') return c.live === 'working' ? ['work', 'Sending'] : ['wait', 'Check it'];
  if (c.state === 'done' && c.live === 'pushed') return ['live', 'Live'];
  if (c.state === 'cancelled') return ['gone', c.live === 'discarded' ? 'Thrown away' : 'Cancelled'];
  return ['bad', 'Stopped'];
}
const projName = id => ((ST.code.projects || []).find(p => p.id === id) || {}).name || '';

function shell() {
  app.innerHTML = `<div class="cx" id="sh">
  <aside class="side">
    <div class="brand"><span class="mark">${STAR}</span>TrivediAI Code</div>
    <button type="button" class="snew" id="new">${I.plus}<span>New chat</span></button>
    <div class="shead">Projects</div>
    <nav class="tree" id="list" aria-label="Projects and chats"></nav>
    <div class="sfoot"><span id="stat"></span><span class="who">${esc(ST.name || '')}<span class="webonly"> · <a href="/account">My account</a> · <a href="/">Home</a></span> · <a href="/ai/">Chat</a></span></div>
  </aside>
  <div class="scrim" id="scrim"></div>
  <section class="main">
    <header class="top"><button type="button" class="ib menu" id="menu" aria-label="Projects and chats" aria-expanded="false">${I.menu}</button><div class="crumb" id="ttl"></div><span class="tsp"></span><button type="button" class="dbtn" id="del" data-act="delete" hidden>${I.trash}<span>Delete chat</span></button></header>
    <div class="thread" id="thread"><div class="col" id="col"></div></div>
    <form class="composer" id="cf" autocomplete="off">
      <div class="box">
        <div class="shots" id="atts"></div>
        <textarea id="q" rows="1" placeholder="Tell the Mac AI what to change" aria-label="Your message"></textarea>
        <div class="crow">
          <div class="plus"><button type="button" class="ib" id="plus" aria-label="Add screenshots, a photo or a file" aria-expanded="false">${I.plus}</button>
            <div class="pmenu" id="pmenu" hidden>
              ${ST.code.vision ? `<button type="button" data-pick="inShot">${I.img}<span>Add screenshots</span></button><button type="button" data-pick="inCam">${I.cam}<span>Take a photo</span></button>` : ''}
              <button type="button" data-pick="inDoc">${I.clip}<span>Attach a file <i>PDF, Word, Excel, text</i></span></button>
            </div></div>
          <select id="np" class="proj" aria-label="Project"><option value="">Pick a project</option>${(ST.code.projects || []).map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>').join('')}</select>
          <span class="tsp"></span>${micBar('q')}
          <button type="submit" class="send" id="send" aria-label="Send">${I.up}</button>
        </div>
        <input type="file" id="inShot" data-in="shot" accept="image/*" multiple hidden><input type="file" id="inCam" data-in="shot" accept="image/*" capture="environment" hidden>
        <input type="file" id="inDoc" data-in="doc" accept=".pdf,.docx,.xlsx,.pptx,.txt,.csv,.md,.json,.html,.js,.css,.xml" multiple hidden>
      </div>
      <p class="fine">The AI on your Mac can make mistakes. Nothing goes live until you press Make it live.</p>
    </form>
  </section></div>`;
  const sh = $('#sh'), q = $('#q');
  $('#new').onclick = () => startNew('');
  $('#menu').onclick = () => drawer(!sh.classList.contains('open')); $('#scrim').onclick = () => drawer(false);
  addEventListener('keydown', e => { if (e.key === 'Escape') drawer(false); });
  if (PHONE_Q && PHONE_Q.addEventListener) PHONE_Q.addEventListener('change', () => { pageClasses(); fit(); drawer(false); });
  if (window.visualViewport) { window.visualViewport.addEventListener('resize', fit); window.visualViewport.addEventListener('scroll', fit); fit(); }
  drawer(false);
  $('#list').onclick = e => {
    const n = e.target.closest('[data-new]'); if (n) { startNew(n.dataset.new); return; }
    const t = e.target.closest('[data-proj]'); if (t) { closed[t.dataset.proj] = !closed[t.dataset.proj]; try { localStorage.setItem('tai.code.closed', JSON.stringify(closed)); } catch (er) { /* none */ } drawList(); return; }
    const dl = e.target.closest('[data-del]'); if (dl) { delChat(dl.dataset.del); return; }
    const b = e.target.closest('[data-id]'); if (b) { drawer(false); open(b.dataset.id); }
  };
  const th = $('#thread');
  th.addEventListener('scroll', () => { stick = th.scrollHeight - th.scrollTop - th.clientHeight < 160; }, { passive: true });
  th.addEventListener('load', e => { if (stick && e.target.tagName === 'IMG') scrollEnd(); }, true);
  const main = $('.main');
  main.addEventListener('click', onClick);
  main.addEventListener('change', e => { if (e.target.matches('[data-in]')) { addFiles([...e.target.files]); e.target.value = ''; } if (e.target.matches('[data-mlang]')) try { localStorage.setItem('tai.micLang', e.target.value); } catch (er) { /* none */ } });
  main.addEventListener('paste', e => { const fs = [...((e.clipboardData || {}).files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });
  main.addEventListener('dragover', e => { e.preventDefault(); main.classList.add('drop'); });
  main.addEventListener('dragleave', e => { if (e.target === main) main.classList.remove('drop'); });
  main.addEventListener('drop', e => { e.preventDefault(); main.classList.remove('drop'); addFiles([...e.dataTransfer.files]); });
  $('#plus').onclick = () => { const m = $('#pmenu'); m.hidden = !m.hidden; $('#plus').setAttribute('aria-expanded', String(!m.hidden)); };
  document.addEventListener('click', e => { if (!e.target.closest('.plus')) { $('#pmenu').hidden = true; $('#plus').setAttribute('aria-expanded', 'false'); } });
  const grow = () => { q.style.height = 'auto'; q.style.height = Math.min(q.scrollHeight, 260) + 'px'; };
  q.addEventListener('input', grow);
  q.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); $('#cf').requestSubmit(); } });
  $('#cf').onsubmit = e => { e.preventDefault(); send(); };
  const on = ST.code && ST.code.ready;
  $('#stat').innerHTML = '<i class="dot' + (on ? '' : ' off') + '"></i>' + (on ? 'Mac ready · ' + esc((ST.code.model || '').replace(/:latest$/, '')) : esc(ST.code ? ST.code.why || 'Not ready' : 'Not ready'));
}
function startNew(project) {
  pick = null; job = null; shots = []; docs = []; newProject = project || '';
  drawer(false); drawList(); drawMain(); $('#q').value = ''; if (!phone() && !INAPP) $('#q').focus();
}
function drawList() {
  const ps = ST.code.projects || [];
  $('#list').innerHTML = ps.map(p => {
    const rows = list.filter(c => c.project === p.id), shut = closed[p.id] === undefined ? !rows.length : closed[p.id];
    return '<div class="pgroup"><div class="prow"><button type="button" class="ptog' + (shut ? '' : ' open') + '" data-proj="' + esc(p.id) + '" aria-expanded="' + !shut + '">' + I.caret + I.folder + '<span>' + esc(p.name) + '</span>' + (rows.length ? '<b>' + rows.length + '</b>' : '') + '</button>' +
      '<button type="button" class="ib pnew" data-new="' + esc(p.id) + '" aria-label="New chat in ' + esc(p.name) + '" title="New chat in ' + esc(p.name) + '">' + I.plus + '</button></div>' +
      (shut ? '' : rows.map(c => { const [k, t] = status(c); return '<div class="crow2' + (c.id === pick ? ' on' : '') + '"><button type="button" class="citem' + (c.id === pick ? ' on' : '') + '" data-id="' + esc(c.id) + '">' + I.chat + '<span class="t">' + esc(c.title || c.ask) + '</span>' + (k === 'live' || k === 'gone' ? '' : '<span class="st ' + k + '">' + t + '</span>') + '</button>' +
        (locked(c) ? '' : '<button type="button" class="ib cdel" data-del="' + esc(c.id) + '" aria-label="Delete chat: ' + esc((c.title || c.ask).slice(0, 60)) + '" title="Delete this chat">' + I.trash + '</button>') + '</div>'; }).join('')) + '</div>';
  }).join('');
}
// ---- the conversation ----
const userMsg = (text, extra) => '<div class="um"><div class="ub">' + (extra || '') + '<p>' + esc(text) + '</p></div></div>';
const aiMsg = inner => '<div class="am"><span class="av">' + STAR + '</span><div class="ab">' + inner + '</div></div>';
function roundStatus(h) {
  return h.live === 'pushed' ? '<span class="st live">Live' + (h.sha ? ' · ' + esc(h.sha) : '') + '</span>' : h.live === 'discarded' ? '<span class="st gone">Thrown away</span>' : h.state === 'cancelled' ? '<span class="st gone">Cancelled</span>' : '<span class="st bad">Not finished</span>';
}
function drawMain() {
  const col = $('#col');
  const del = $('#del'); del.hidden = !pick || !job; del.disabled = locked(job);
  del.title = locked(job) ? 'The AI is working on this chat. Cancel it first, then you can delete it.' : 'Delete this whole chat';
  if (!pick) {
    $('#ttl').innerHTML = '<span>' + (newProject ? esc(projName(newProject)) : 'TrivediAI Code') + '</span>' + (newProject ? '<i>/</i><b>New chat</b>' : '');
    const n = list.filter(busy).length;
    col.innerHTML = '<div class="hello"><span class="mark big">' + STAR + '</span><h1>What should change?</h1><p>Pick a project, then say it in plain words. Add a screenshot, a photo or a file with <b>+</b>, or press the mic and speak. The AI on your Mac makes the change in its own copy of the code and shows you before and after pictures. Nothing goes live until you press <b>Make it live</b>.</p>' +
      (n ? '<p class="hint">' + n + ' change' + (n > 1 ? 's are' : ' is') + ' already in line; this one waits its turn.</p>' : '') +
      (ST.code.ready ? '' : '<p class="err">' + esc(ST.code.why || 'Code mode is not ready on the Mac yet.') + '</p>') + '</div>';
    syncComposer(); return;
  }
  if (!job) { col.innerHTML = '<p class="boot">Loading…</p>'; syncComposer(); return; }
  const j = job, at = nearEnd();
  $('#ttl').innerHTML = '<span>' + esc(j.projectName || projName(j.project)) + '</span><i>/</i><b>' + esc(((j.history || [])[0] || j).ask || '') + '</b>';
  let out = '';
  // his messages of one round, each followed by the AI's answer to it (earlier answers are kept in "replies")
  const talk = (o, pre) => [o.ask, ...(o.more || [])].map((t, i, all) => userMsg(t, attsOf(j.id, o, i, pre)) +
    (i < all.length - 1 && (o.replies || [])[i] ? aiMsg('<p class="sum">' + esc(o.replies[i].summary || '') + '</p>' + looks(o.replies[i], j.id, o.replies[i].pfx)) : '')).join('');
  (j.history || []).forEach((h, hi) => {
    const pre = 'r' + (hi + 1);
    out += talk(h, pre) + aiMsg('<p class="sum">' + roundStatus(h) + ' ' + esc(h.summary || h.error || '') + '</p>' + looks(h, j.id, pre));
  });
  out += talk(j, '');
  const seen = (j.seen || []).length ? '<details class="seen"><summary>What the picture reader saw in your screenshot' + (j.seen.length > 1 ? 's' : '') + '</summary>' + j.seen.map((t, i) => '<p><b>Screenshot ' + (i + 1) + ':</b> ' + esc(t) + '</p>').join('') + '</details>' : '';
  const steps = (j.steps || []).slice(-6).map(t => '<li>' + esc(t) + '</li>').join('');
  if (j.state === 'review') {
    const tests = j.testsOk === true ? '<span class="ok">Safety tests passed</span>' : j.testsOk === false ? '<span class="bad">Safety tests failed</span>' : '<span class="na">The safety tests run on GitHub before anything is published.</span>';
    out += aiMsg('<p class="sum">' + esc(j.summary || 'The change is ready.') + '</p>' + (j.projectNote ? '<p class="hint">' + esc(j.projectNote) + '</p>' : '') + seen + looks(j) +
      '<details class="files"><summary>Files changed (' + Math.max(0, (j.changes || []).length - 1) + ')</summary><ul>' + (j.changes || []).slice(0, -1).map(f => '<li><code>' + esc(f.split('|')[0].trim()) + '</code><span>' + esc((f.split('|')[1] || '').trim()) + '</span></li>').join('') + '</ul></details>' +
      '<details class="diff"' + (j.diffOpen ? ' open' : '') + '><summary data-diff>Show the exact changes</summary><pre>' + (j.diff ? diffHtml(j.diff) : 'Loading…') + '</pre></details>' +
      '<p class="tests">' + tests + '</p>' + (j.testsOk === false && j.tests ? '<pre class="tlog">' + esc(j.tests) + '</pre>' : '') + (j.error ? '<p class="err">' + esc(j.error) + '</p>' : '') +
      (j.live === 'working' ? '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + esc(j.note || 'Working') + '…</b></div>'
        : '<div class="acts"><button type="button" class="btn sun sm" data-act="live">Make it live</button><button type="button" class="btn line sm" data-act="discard">Throw it away</button><span class="hint">Or type below to ask for more changes to this.</span></div>'));
  } else if (j.state === 'done' && j.live === 'pushed') {
    out += aiMsg('<p class="sum">' + roundStatus(j) + ' ' + esc(j.summary || '') + '</p>' + seen + looks(j) + '<p class="hint">Sent to GitHub. It runs the safety tests and puts it live in about 2 minutes; if a test fails, the website stays as it was. Type below to keep going.</p>');
  } else if (j.state === 'cancelled') {
    out += aiMsg('<p class="sum">' + roundStatus(j) + ' ' + (j.live === 'discarded' ? 'Thrown away. Nothing was changed on the website.' : 'Cancelled. Nothing was changed on the website.') + '</p><p class="hint">Type below to ask for something else in this chat.</p>');
  } else if (j.state === 'failed') {
    out += aiMsg('<p class="err">' + esc(j.error || 'It stopped with a problem.') + '</p>' + (steps ? '<ul class="steps">' + steps + '</ul>' : '') + '<div class="acts"><button type="button" class="btn line sm" data-act="again">Ask the same again</button><span class="hint">Or type below to try it a different way.</span></div>');
  } else {
    const el = j.started ? Date.now() - j.started : 0;
    out += aiMsg('<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + (j.state === 'new' ? 'Sending your files…' : j.state === 'waiting' ? (j.ahead ? 'Waiting for ' + j.ahead + ' change' + (j.ahead > 1 ? 's' : '') + ' ahead of it' : 'Starting…') : 'Working on ' + esc(j.projectName || 'your project') + '…') + '</b>' + (j.state === 'working' && el ? '<span class="tm">' + mmss(el) + ' · usually 3 to 15 min</span>' : '') + '</div>' +
      seen + (steps ? '<ul class="steps">' + steps + '</ul>' : '') + '<div class="acts"><button type="button" class="btn line sm" data-act="cancel">Cancel</button><span class="hint">You can close this page or start another chat; this one keeps working on the Mac.</span></div>');
  }
  col.innerHTML = out + (j.model ? '<p class="meta">' + esc(j.model.replace(/:latest$/, '')) + ' on your Mac</p>' : '');
  syncComposer();
  if (at) scrollEnd();
}
let stick = true;   // stay at the newest message while pictures load, until he scrolls up himself
const nearEnd = () => stick;
const scrollEnd = () => { const t = $('#thread'); if (t) { t.scrollTop = t.scrollHeight; stick = true; } };
// The message box: never redrawn; only its hint and what is allowed change.
function syncComposer() {
  const q = $('#q'), np = $('#np'), s = $('#send'), w = busy(job) && !!pick;
  np.hidden = !!pick; if (!pick && newProject && np.value !== newProject) np.value = newProject;
  q.disabled = w; s.disabled = w || !ST.code.ready;
  q.placeholder = !pick ? 'Tell the Mac AI what to change' : w ? 'The AI is working on this. You can start another chat meanwhile.' : job && job.state === 'review' ? 'Ask for more changes to this, or press Make it live above' : 'Keep going: ask for the next change';
  drawAtts();
}
async function send() {
  const q = $('#q'), text = q.value.trim(), s = $('#send');
  if (docs.some(d => d.reading)) { alert('A file is still being read. Try again in a moment.'); return; }
  s.disabled = true;
  try {
    if (!pick) {
      const project = $('#np').value;
      if (!project) { alert('Pick which project to change (next to the + button).'); $('#np').focus(); return; }
      if (text.length < 8) { alert('Say a bit more about what you want changed.'); q.focus(); return; }
      const r = await api('POST', 'code', { project, ask: text, ...counts() });
      q.value = ''; q.dispatchEvent(new Event('input'));
      await sendAtts(r); newProject = ''; await refresh(); await open(r.job.id);
    } else {
      if (!job || busy(job)) return;
      if (text.length < 4) { q.focus(); return; }
      const r = await api('POST', 'code/act', { job: job.id, act: 'more', ask: text, ...counts() });
      q.value = ''; q.dispatchEvent(new Event('input'));
      await sendAtts(r); job = Object.assign(r.job, { state: 'waiting', diff: '', diffOpen: false }); drawMain(); scrollEnd(); await refresh(true);
    }
  } catch (err) { alert(err.message); } finally { syncComposer(); }
}
// ---- files and screenshots with a message (the same readers as the TrivediAI chat) ----
const TXT = /\.(txt|md|markdown|csv|tsv|json|xml|html?|js|mjs|cjs|ts|tsx|jsx|py|css|scss|sql|ya?ml|log|ini|toml|cfg|conf|env\.example|java|kt|swift|c|cc|cpp|h|hpp|cs|php|rb|go|rs|sh|bat|ps1|vb|r|m|pl|lua|dart|svg|rtf)$/i;
const AUDX = /\.(mp3|m4a|wav|aac|ogg)$/i, DOC_MAX = 240000;
async function unzip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), out = {};
  let e = -1; for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('not a zip');
  let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true);
  for (let k = 0; k < n; k++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    out[name] = async () => { const st = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), raw = u8.subarray(st, st + csize);
      if (method === 0) return new TextDecoder().decode(raw);
      return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); };
  }
  return out;
}
const unxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(d)).replace(/&amp;/g, '&');
async function readDoc(f) {
  const n = f.name.toLowerCase();
  if (n.endsWith('.pdf') || f.type === 'application/pdf') {
    const pdfjs = await import('/ai/vendor/pdfjs/pdf.min.js'); pdfjs.GlobalWorkerOptions.workerSrc = '/ai/vendor/pdfjs/pdf.worker.min.js';
    const buf = await f.arrayBuffer();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise; let t = '';
    for (let i = 1; i <= pdf.numPages && t.length < DOC_MAX; i++) { const c = await (await pdf.getPage(i)).getTextContent(); t += '\n--- page ' + i + ' ---\n' + c.items.map(x => x.str + (x.hasEOL ? '\n' : ' ')).join(''); }
    if (!t.replace(/--- page \d+ ---|\s/g, '')) throw new Error('no text in it (it looks like a scanned PDF; the AI here only reads text)');
    return { kind: 'PDF', text: t };
  }
  if (/\.(docx|xlsx|pptx)$/.test(n)) {
    const z = await unzip(await f.arrayBuffer());
    if (n.endsWith('.docx')) { const x = await z['word/document.xml'](); return { kind: 'Word', text: unxml(x.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '')) }; }
    if (n.endsWith('.pptx')) { const names = Object.keys(z).filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/))); let t = '';
      for (const k of names) t += '\n--- slide ' + k.match(/\d+/)[0] + ' ---\n' + unxml((await z[k]()).replace(/<\/a:p>/g, '\n').replace(/<[^>]+>/g, ''));
      return { kind: 'PowerPoint', text: t }; }
    const ss = z['xl/sharedStrings.xml'] ? [...(await z['xl/sharedStrings.xml']()).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => unxml(m[1].replace(/<[^>]+>/g, ''))) : [];
    const wb = z['xl/workbook.xml'] ? await z['xl/workbook.xml']() : '', names = [...wb.matchAll(/<sheet [^>]*name="([^"]*)"/g)].map(m => unxml(m[1]));
    const sheets = Object.keys(z).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/))); let t = '';
    for (const [i, k] of sheets.entries()) {
      t += '\n--- sheet ' + (names[i] || i + 1) + ' ---\n';
      for (const row of (await z[k]()).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
        const cells = [...row[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(c => { const ty = (c[1].match(/t="(\w+)"/) || [])[1], val = ((c[2] || '').match(/<v>([\s\S]*?)<\/v>/) || [])[1], is = ((c[2] || '').match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1];
          return ty === 's' ? (ss[Number(val)] || '') : ty === 'inlineStr' ? unxml(is || '') : unxml(val || ''); });
        t += cells.join('\t') + '\n'; if (t.length > DOC_MAX) break;
      }
    }
    return { kind: 'Excel', text: t };
  }
  if (TXT.test(n) || /^text\//.test(f.type) || f.type === 'application/json') return { kind: 'Text', text: await f.text() };
  if (/\.(doc|xls|ppt|pages|numbers|key)$/.test(n)) throw new Error('save it as a newer Word, Excel or PowerPoint file (.docx, .xlsx, .pptx) or as a PDF, then add it again');
  throw new Error('this kind of file cannot be read here');
}
// What goes with a request (a new change or the keep-going box): screenshots and photos (the picture reader on the Mac describes them)
// and files: PDF, Word, Excel, PowerPoint and text, turned into text here in the browser (the same readers as the TrivediAI chat); the Mac AI reads the text.
function addFiles(files) {
  for (const f of files) {
    if (/^image\//.test(f.type) || PIC.test(f.name || '')) {
      if (!ST.code.vision) { alert('Screenshots work once the picture reader is installed on the Mac (file 20).'); continue; }
      if (shots.length >= 6) { alert('Up to 6 screenshots with one request.'); continue; }
      if (f.size > 40 * 1024 * 1024) { alert((f.name || 'That picture') + ' is too big (40 MB at most).'); continue; }
      shots.push({ file: f.name ? f : new File([f], 'screenshot.png', { type: f.type || 'image/png' }), url: URL.createObjectURL(f) });
    } else {
      if (docs.length >= 6) { alert('Up to 6 files with one request.'); continue; }
      if (f.size > 60 * 1024 * 1024) { alert((f.name || 'That file') + ' is too big (60 MB at most).'); continue; }
      const d = { name: f.name || 'file', reading: true }; docs.push(d);
      readDoc(f).then(r => { d.kind = r.kind; d.text = r.text.slice(0, DOC_MAX); }, e => { d.err = e.message; }).finally(() => { d.reading = false; drawAtts(); });
    }
  }
  drawAtts();
}
function drawAtts() {
  const el = $('#atts'); if (!el) return;
  el.innerHTML = shots.map((x, i) => '<span class="shot"><img src="' + esc(x.url) + '" alt="Screenshot ' + (i + 1) + '"><button type="button" data-unshot="' + i + '" aria-label="Remove screenshot ' + (i + 1) + '">✕</button></span>').join('') +
    docs.map((d, i) => '<span class="dchip' + (d.err ? ' bad' : '') + '"><b>' + esc(d.name) + '</b><i>' + (d.reading ? 'reading…' : d.err ? 'cannot read it: ' + esc(d.err) : esc(d.kind) + ' · ' + (Math.round(d.text.length / 100) / 10) + 'k letters') + '</i><button type="button" data-undoc="' + i + '" aria-label="Remove ' + esc(d.name) + '">✕</button></span>').join('');
}
const counts = () => ({ shots: shots.length, docs: docs.filter(d => d.text).length });
async function sendAtts(r, b) {   // r: the answer to "new change" or "more" (which pieces to send); sends them, then starts it
  const up = r.upload || []; if (!up.length) return;
  const sh = shots.slice(), dc = docs.filter(d => d.text);
  if (b) b.textContent = 'Sending files…';
  for (const k of up) {
    const m = /^(shot|doc)(\d+)$/.exec(k), x = m[1] === 'shot' ? sh.shift() : dc.shift(); if (!x) continue;
    await upload('code/upload?job=' + encodeURIComponent(r.job.id) + '&kind=' + k, m[1] === 'shot' ? x.file : new File([x.text], x.name + '.txt', { type: 'text/plain' }));
  }
  await api('POST', 'code/start', { job: r.job.id });
  shots.forEach(x => URL.revokeObjectURL(x.url)); shots = []; docs = [];
}
// what he attached to one message of the chat (msg 0: the request, 1...: each "more"); pre: 'r1'... for earlier rounds
function attsOf(id, o, msg, pre) {
  const a = (o.atts || []).filter(x => x.msg === msg);
  if (!o.atts && msg === 0 && o.shots) for (let i = 1; i <= o.shots; i++) a.push({ t: 'shot', k: 'shot' + i });   // chats from before files
  if (!a.length || (!pre && o.state === 'new')) return '';
  return '<div class="myshots">' + a.map(x => x.t === 'shot' ? '<a href="' + fileSrc(id, pre + x.k) + '" target="_blank" rel="noopener"><img src="' + fileSrc(id, pre + x.k) + '" alt="Your screenshot"></a>'
    : '<a class="dchip" href="' + fileSrc(id, pre + x.k) + '" target="_blank" rel="noopener"><b>' + esc((x.name || 'File').replace(/\.txt$/, '')) + '</b><i>file you attached</i></a>').join('') + '</div>';
}
// "How it looks": before and after pictures the Mac took of the pages this change touched (sample data, never the real data).
const fileSrc = (id, kind, v) => '/api/tai/code/view?job=' + encodeURIComponent(id) + '&kind=' + kind + '&v=' + (v || 0);
function looks(j, id, pre) {
  id = id || j.id; pre = pre || '';
  const v = (j.views || []).filter(x => x.after);
  if (!v.length) return j.viewsWhy ? '<p class="hint">' + esc(j.viewsWhy) + '</p>' : '';
  const src = (side, i) => fileSrc(id, pre + side + (i + 1), (j.more || []).length);
  return '<div class="looks"><b>How it looks</b><span class="hint">Pictures taken on your Mac with made-up sample data. Click a picture to see it full size.</span>' +
    (j.views || []).map((x, i) => !x.after ? '' : '<div class="look"><span class="lurl">' + esc(x.url) + '</span><div class="pair">' +
      (x.before ? '<a href="' + src('before', i) + '" target="_blank" rel="noopener"><span>Before</span><img src="' + src('before', i) + '" alt="' + esc(x.url) + ' before the change"></a>' : '') +
      '<a href="' + src('after', i) + '" target="_blank" rel="noopener"><span>After</span><img src="' + src('after', i) + '" alt="' + esc(x.url) + ' after the change"></a></div>' +
      (x.error ? '<p class="hint">The page showed an error: ' + esc(x.error) + '</p>' : '') + '</div>').join('') + '</div>';
}
async function upload(path, file) {
  for (let off = 0; off < file.size;) {
    const piece = file.slice(off, off + PIECE), r = await fetch('/api/tai/' + path + '&offset=' + off + '&total=' + file.size + '&name=' + encodeURIComponent(file.name || 'screenshot.png'), { method: 'POST', credentials: 'same-origin', headers: { 'x-ld': '1', 'content-type': 'application/octet-stream' }, body: piece });
    if (!r.ok) { let d = {}; try { d = await r.json(); } catch (e) { /* none */ } throw new Error(d.error || 'The upload stopped (' + r.status + ').'); }
    off += piece.size;
  }
}
function diffHtml(d) {
  return esc(d.length > 120000 ? d.slice(0, 120000) + '\n…' : d).split('\n').map(l => /^\+(?!\+\+)/.test(l) ? '<ins>' + l + '</ins>' : /^-(?!--)/.test(l) ? '<del>' + l + '</del>' : /^@@/.test(l) ? '<i>' + l + '</i>' : l).join('\n');
}
// Voice (Dec 16 2026): speak the change instead of typing it, same as the chat (browser speech: English, Gujarati, Hindi).
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function micBar(target) {
  if (!SR) return '';
  let l = 'en-US'; try { l = localStorage.getItem('tai.micLang') || 'en-US'; } catch (e) { /* none */ }
  return '<span class="micbar"><select class="mlang" data-mlang aria-label="Language you speak">' + [['en-US', 'EN'], ['gu-IN', 'ગુ'], ['hi-IN', 'हि']].map(x => '<option value="' + x[0] + '"' + (x[0] === l ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select>' +
    '<button type="button" class="mic" data-mic="' + target + '" aria-label="Speak instead of typing" title="Speak instead of typing"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3zm5-3a5 5 0 01-10 0M12 17v4m-3 0h6"/></svg></button></span>';
}
function mic(b) {
  if (rec) { rec.stop(); return; }
  const q = document.getElementById(b.dataset.mic), ml = b.parentNode.querySelector('[data-mlang]'); if (!q) return;
  rec = new SR(); rec.lang = ml ? ml.value : 'en-US'; rec.continuous = true; rec.interimResults = true;
  const base = q.value ? q.value.replace(/\s*$/, ' ') : ''; let done = '';
  rec.onresult = e => { let live = ''; for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) done += e.results[i][0].transcript; else live += e.results[i][0].transcript; } q.value = base + done + live; };
  rec.onerror = e => { if (e.error === 'not-allowed') alert('Allow the microphone for trivedipos.com in your browser to speak your change.'); else if (e.error !== 'no-speech' && e.error !== 'aborted') alert('The microphone stopped: ' + e.error); };
  rec.onend = () => { rec = null; b.classList.remove('on'); b.setAttribute('aria-label', 'Speak instead of typing'); if (document.body.contains(q)) q.focus(); };
  rec.start(); b.classList.add('on'); b.setAttribute('aria-label', 'Stop listening');
}
async function onClick(e) {
  const mb = e.target.closest('[data-mic]'); if (mb) { mic(mb); return; }
  const pk = e.target.closest('[data-pick]'); if (pk) { $('#pmenu').hidden = true; $('#' + pk.dataset.pick).click(); return; }
  const us = e.target.closest('[data-unshot]'); if (us) { const x = shots.splice(Number(us.dataset.unshot), 1)[0]; if (x) URL.revokeObjectURL(x.url); drawAtts(); return; }
  const ud = e.target.closest('[data-undoc]'); if (ud) { docs.splice(Number(ud.dataset.undoc), 1); drawAtts(); return; }
  if (e.target.closest('[data-diff]')) {
    setTimeout(() => { if (job) job.diffOpen = !!e.target.closest('details').open; }, 0);
    if (job && !job.diff) { try { const r = await api('GET', 'code/job?diff=1&job=' + encodeURIComponent(job.id)); job.diff = r.job.diff || '(no changes)'; } catch (err) { job.diff = 'Could not load the changes: ' + err.message; } job.diffOpen = true; drawMain(); }
    return;
  }
  const b = e.target.closest('[data-act]'); if (!b || !job) return;
  const act = b.dataset.act, jid = job.id;
  if (act === 'again') { $('#q').value = job.ask; $('#q').dispatchEvent(new Event('input')); $('#q').focus(); return; }
  if (act === 'delete') { if (locked(job)) { alert('The AI is working on this chat. Press Cancel first, then you can delete it.'); return; } delChat(jid); return; }
  if (act === 'cancel') { if (!confirm('Cancel this change?')) return; try { await api('POST', 'code/cancel', { job: jid }); } catch (err) { alert(err.message); } return refresh(true); }
  if (act === 'discard' && !confirm('Throw this change away? Nothing on the website changes.')) return;
  if (act === 'live' && !confirm(job.testsOk === false ? 'The safety tests failed, so GitHub will not publish it. Send it anyway?' : 'Put this change live on trivedipos.com?')) return;
  b.disabled = true;
  try { const r = await api('POST', 'code/act', { job: jid, act }); job = Object.assign(r.job, { diff: '', diffOpen: false }); } catch (err) { alert(err.message); }
  await refresh(true);
}
async function delChat(id) {
  const c = list.find(x => x.id === id) || job || {};
  if (!confirm('Delete this whole chat?\n\n"' + String(c.title || c.ask || '').slice(0, 120) + '"\n\nIts messages and pictures are removed. Changes that are already live stay live.')) return;
  try { await api('POST', 'code/act', { job: id, act: 'delete' }); } catch (err) { alert(err.message); return; }
  if (pick === id) startNew(c.project || ''); await refresh(false);
}
async function open(id) { if (id !== pick) { shots = []; docs = []; } stick = true; pick = id; job = null; drawList(); drawMain(); await loadJob(); scrollEnd(); }
async function loadJob() {
  if (!pick) return;
  try { const r = await api('GET', 'code/job?job=' + encodeURIComponent(pick)); const keep = job && job.id === r.job.id ? { diff: job.diff, diffOpen: job.diffOpen } : {}; job = Object.assign(r.job, keep); }
  catch (e) { job = { id: pick, state: 'failed', error: e.message }; }
  drawMain();
}
async function refresh(withJob) {
  try { const r = await api('GET', 'code/list'); list = r.changes || []; } catch (e) { /* next time */ }
  drawList(); if (withJob) await loadJob(); else if (!pick) drawMain();
}
function tick() {
  clearTimeout(timer);
  const live = list.some(busy) || busy(job);
  timer = setTimeout(async () => { if (!document.hidden) { await refresh(false); const j = job; if (pick && j && (busy(j) || list.some(c => c.id === pick && (c.state !== j.state || c.live !== j.live)))) await loadJob(); } tick(); }, live ? 3000 : 20000);
}
function noAccess() {
  document.title = 'No access · TrivediAI Code';
  app.innerHTML = '<div class="cx noacc"><div><span class="mark big">' + STAR + '</span><h1>You don\'t have access to this page.</h1><p>TrivediAI Code is only for the site owner.</p><a class="btn sun" href="/">Go to the home page</a></div></div>';
}
async function boot() {
  try { ST = await api('GET', 'status'); } catch (e) { if (e.status === 401) { location.replace('/signin?next=' + encodeURIComponent('/ai/code/')); return; } app.innerHTML = '<p class="boot">' + esc(e.message) + '</p>'; return; }
  if (!ST.can || !ST.admin || !ST.code) return noAccess();
  shell(); await refresh(false);
  const want = new URLSearchParams(location.search).get('change'); if (want && list.some(c => c.id === want)) await open(want); else drawMain();
  tick();
}
boot();
})();
