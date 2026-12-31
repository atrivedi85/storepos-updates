/* My code (trivedipos.com/ai/mycode, Dec 30 2026). Owner: "make sure everybody gets that code option so they can do their own coding".
   Every login with TrivediAI builds their OWN small web page apps here. It is the web twin of the Android app's My code (MyCode.kt) and uses the
   same helper as the Windows program: POST /api/tai/build/step, GET /api/tai/build/read. The server gives ONE next step; this page applies it to the
   project, which is kept in this browser only (localStorage). Nothing is run anywhere. The finished app is shown in a locked frame that cannot
   reach this site, its sign-in or its data. This is NOT the owner's Code mode (/ai/code, /api/tai/code...), which stays for the site owner only. */
(function () {
'use strict';
const L = window.MyCodeLogic, $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STAR = '<span class="star"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"/></svg></span>';
const UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>', STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/></svg>';
const KEY = 'tai.mycode.', POLL_MS = 1000, POLL_MAX = 10 * 60 * 1000, MAX_FAILS = 6;
let ST = null, list = [], open = null, busy = null, status = '', stopFlag = false, draft = '';
// On a phone: the same four tabs as the chat page (Dec 30 2026). Code is this page; the others lead back to /ai.
const tabIcon = d => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
const TABS = '<nav class="lktabs" aria-label="TrivediAI"><a href="/ai/" aria-label="Chat" title="Chat">' + tabIcon('<path d="M5 5h14a1 1 0 011 1v10a1 1 0 01-1 1H10l-5 4V6a1 1 0 011-1z"/>') + '</a><a href="/ai/?tab=projects" aria-label="Projects" title="Projects">' + tabIcon('<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>') +
  '</a><a class="on" href="/ai/mycode/" aria-current="page" aria-label="Code" title="Code">' + tabIcon('<path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/>') + '</a><a href="/ai/?tab=settings" aria-label="Settings" title="Settings">' + tabIcon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3h.1a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8v.1a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>') + '</a></nav>';
// Inside the all-in-one "Trivedi" app (Dec 30 2026), the same as the chat page (look.js): a newer app gives window.trivediApp.showApps() and
// .pageTabs(true / false). Then "Apps" is a fifth button at the end of the tabs and the app shows no row of its own. An older app, or a browser,
// has neither call: no button, nothing is told.
const DOTS = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">' + [5, 12, 19].map(y => [5, 12, 19].map(x => '<circle cx="' + x + '" cy="' + y + '" r="1.9"/>').join('')).join('') + '</svg>';
const appBridge = () => { const a = window.trivediApp; return a && typeof a.showApps === 'function' && typeof a.pageTabs === 'function' ? a : null; };
const tabsHtml = () => (appBridge() ? TABS.replace('class="lktabs"', 'class="lktabs hasapps"').replace('</nav>', '<button type="button" class="lkapps" data-lkapps aria-label="Apps: go to another app" title="Apps">' + DOTS + '<span>Apps</span></button></nav>') : TABS);
const PHONE_Q = window.matchMedia ? window.matchMedia('(max-width:600px)') : null;   // the tabs show on a phone-size window only (mycode.css)
let toldTabs = null;
function tellApp() {
  const a = appBridge(); if (!a) return;
  const on = !!(PHONE_Q && PHONE_Q.matches && $('.lktabs .lkapps')); if (on === toldTabs) return;
  toldTabs = on; try { a.pageTabs(on); } catch (e) { toldTabs = null; }
}
if (PHONE_Q && PHONE_Q.addEventListener) PHONE_Q.addEventListener('change', tellApp);
let ghold = null, since = 0, tick = 0;   // the gauge's holder; when the AI started on this request; the once-a-second clock

async function api(method, path, body) {
  let r;
  try { r = await fetch('/api/tai/' + path, { method, credentials: 'same-origin', headers: body !== undefined ? { 'x-ld': '1', 'content-type': 'application/json' } : { 'x-ld': '1' }, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch (e) { const x = new Error('No connection to TrivediAI. Check the internet and try again.'); x.offline = true; throw x; }
  let j = null; try { j = await r.json(); } catch (e) { /* not JSON */ }
  if (!r.ok || (j && j.error)) { const x = new Error((j && j.error) || 'TrivediAI answered with an error. Try again.'); x.status = r.status; throw x; }
  return j || {};
}
// ----- the projects, kept in this browser -----
const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(KEY + k)); return v == null ? d : v; } catch (e) { return d; } };
function put(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
const saveIndex = () => put('index', list.map(p => ({ id: p.id, name: p.name, upd: p.upd })));
function load(p) { if (!p.d) p.d = get('p.' + p.id, null) || { steps: [], history: [], files: {}, state: { reads: [], preview: null }, task: '', asking: false }; return p.d; }
function save(p) { p.d.steps = p.d.steps.slice(-200); const ok = put('p.' + p.id, p.d); if (!ok) say(p, 'error', 'This browser has no room left for your apps. Delete an app you no longer need, then ask again.'); saveIndex(); return ok; }
const say = (p, kind, text) => { load(p).steps.push({ kind, text }); if (open === p) drawThread(); };

// ----- the loop: one step at a time -----
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Dec 30 2026 (owner: "he went to home screen on his browser and it stopped working"): a phone freezes a page that is not on the screen, or closes it.
// So (1) time asleep does not count as "too long" or "lost connection", (2) which app is being built and which step is being waited for is written
// down (RUN), and the page carries on by itself when it is opened again.
const RUN = 'run', BEAT_MS = 4000, STALE_MS = 15000, BUSY_RE = /busy with other people/i;
const mark = (p, id) => put(RUN, { pid: p.id, id: id || '', t: Date.now() });
const unmark = () => { try { localStorage.removeItem(KEY + RUN); } catch (e) { /* nothing kept */ } };
async function poll(id, p) {
  let waited = 0, last = Date.now(), bad = 0, beat = 0;
  while (waited < POLL_MAX) {
    if (stopFlag) throw { stopped: true };
    const now = Date.now(), gap = now - last; last = now;
    if (gap > 5000) bad = 0; else waited += gap;   // the page was asleep: that time is not the AI's fault
    if (p && now - beat > BEAT_MS) { beat = now; mark(p, id); }
    try { const r = await api('GET', 'build/read?id=' + encodeURIComponent(id)); bad = 0; if (r.done) { if (r.error) throw new Error(r.error); if (!r.action) throw new Error('The AI sent an answer this page could not read.'); return r.action; } }
    catch (e) { if (!e.offline) throw e; if (++bad >= 4 && !document.hidden) { if (bad >= 30) throw new Error('Lost the connection to TrivediAI. Check the internet and try again.'); status = 'Waiting for the internet'; drawWork(); } }
    await sleep(POLL_MS);
  }
  throw new Error('The AI took too long to answer (over 10 minutes).');
}
async function ask(body, quiet) {   // start one step; wait (not fail) when the Mac is full or the internet blinked
  for (let i = 0; ; i++) {
    try { const r = await api('POST', 'build/step', body); if (!r.id) throw new Error('The server did not accept the task.'); return r.id; }
    catch (e) { const wait = e.offline || BUSY_RE.test(e.message || ''); if (quiet || !wait || i >= 60 || stopFlag) throw e; status = e.offline ? 'Waiting for the internet' : 'Waiting for a free place on the Mac'; drawWork(); await sleep(5000); }
  }
}
// Two helpers: when the page links two files that are not written yet and nobody else is using the Mac, both are written at the same moment.
async function helpers(p, d, step) {
  if (!get('helpers', false)) return 0;   // OFF for everyone until the owner has seen the real speed on his Mac and said yes (a tester turns it on in one browser only)
  const want = L.missing(d.files, d.state).slice(0, 2); if (want.length < 2) return 0;
  let load = null; try { load = await api('GET', 'load'); } catch (e) { return 0; }
  if (!L.roomForHelpers({ ...load, jobs: (load.jobs || []).filter(j => !(j.mine && j.kind === 'build')) })) return 0;
  status = 'Step ' + step + ': two helpers are writing ' + want[0] + ' and ' + want[1]; drawWork(); if (window.TaiGauge) window.TaiGauge.refresh();
  const one = async (path, other) => { const id = await ask(L.stepBody(L.helperTask(d.task, path, other), d.history, p.name, d.files, d.state, null), true); const a = await poll(id); return a && a.do === 'write' && L.safeRel(a.path) === path ? a : null; };
  const got = await Promise.allSettled([one(want[0], want[1]), one(want[1], want[0])]);
  if (stopFlag) throw { stopped: true };
  let n = 0;
  for (const g of got) { const a = g.status === 'fulfilled' && g.value; if (!a) continue; const out = L.apply(d.files, d.state, a); if (out.failed) continue; n++; d.history.push(L.note(a, out.reply)); say(p, out.kind, out.text); }
  d.history = d.history.slice(-30); p.upd = Date.now(); save(p);
  return n;   // a helper that failed or wrote something else is simply ignored: the next ordinary step writes that file
}
async function loop(p, text, resumeId) {
  const d = load(p);
  if (text != null) { if (d.asking && d.history.length && d.task) d.history[d.history.length - 1].result = ('The person answered: ' + text).slice(0, 300); else d.task = text.slice(0, 4000); d.asking = false; save(p); }
  let lastRun = null, fails = 0, lost = 0, shared = false;
  for (let step = 1; step <= L.MAX_STEPS; step++) {
    if (stopFlag) throw { stopped: true };
    status = 'Step ' + step + ': thinking'; drawWork(); if (step > 1 && window.TaiGauge) window.TaiGauge.refresh();
    let id = resumeId; resumeId = '';
    if (!id) { mark(p, ''); id = await ask(L.stepBody(d.task, d.history, p.name, d.files, d.state, lastRun)); status = 'Step ' + step + ': thinking'; drawWork(); }
    mark(p, id);
    let a;
    try { a = await poll(id, p); }
    catch (e) { if (e && e.status === 404 && ++lost <= 3) { step--; continue; } throw e; }   // the Mac no longer has that step (the page slept too long): ask for it again
    if (stopFlag) throw { stopped: true };
    mark(p, '');
    const out = L.apply(d.files, d.state, a);
    if (a.do === 'run') lastRun = { cmd: String(a.cmd || '').slice(0, 400), exit: 1, out: L.NO_RUN };
    d.history.push(L.note(a, a.do === 'done' ? 'Finished. The request was: ' + d.task : out.reply)); d.history = d.history.slice(-30);
    if (a.do === 'ask_user') d.asking = true;
    p.upd = Date.now();
    if (!out.failed) { fails = 0; say(p, out.kind, out.text); } else fails++;
    save(p);
    if (out.end) return;
    if (fails >= MAX_FAILS) throw new Error('The AI could not get this right after several tries. Ask again in different words.');
    if (!shared && a.do === 'write' && !out.failed) { const n = await helpers(p, d, step + 1); if (n) { shared = true; step += 1; } }
  }
  throw new Error('I stopped after ' + L.MAX_STEPS + ' steps without finishing. You can ask me to carry on.');
}
// ----- the AI computer builds by itself (Dec 30 2026) -----
// Owner: "move the whole build onto your Mac so it keeps going and finishes even with the phone off or the page closed". The page hands the whole
// small project to the Mac once (POST build/job); the Mac runs every step and keeps the result. This page only asks what is new (GET build/job) and
// brings its own copy in this browser up to date, bit by bit. The job's id is made here, written down with the app (d.job), and is this browser's
// secret: only this browser can fetch the result. A Mac program older than this answers "not available": then the old loop above builds, as before.
const JOB_MS = 1500, LIVE = ['working', 'waiting'], CLOSE_NOTE = 'You can close this page. Your AI computer keeps building, and the app will be here when you come back.';
let onMac = false, jobsOff = 0;   // the Mac is running this build right now; until when not to ask an older Mac program again
const newId = () => { const a = new Uint8Array(16); crypto.getRandomValues(a); return Array.from(a, x => x.toString(16).padStart(2, '0')).join(''); };
const away = e => e.offline || e.status === 502 || e.status === 503 || e.status === 504;   // the internet or the Mac cannot be reached right now: wait, do not give up
async function startJob(p, d) {   // true: the Mac builds it. false: this Mac program is older (or the app is too big to send at once): build the old way
  if (Date.now() < jobsOff) { if (d.job && !d.job.on) { delete d.job; save(p); } return false; }
  if (!d.job) { d.job = { id: newId(), n: 0, f: 0, on: false }; if (!save(p)) { delete d.job; throw new Error('This browser has no room left for your apps. Delete an app you no longer need, then ask again.'); } }
  for (let i = 0; ; i++) {
    try {
      const r = await api('POST', 'build/job', { id: d.job.id, task: d.task, history: d.history, state: d.state, project: { name: p.name.slice(0, 60), files: d.files } });
      if (!r.id) { jobsOff = Date.now() + 10 * 60 * 1000; delete d.job; save(p); return false; }
      d.job.on = true; save(p); return true;
    } catch (e) {
      if (e.status === 413) { delete d.job; save(p); return false; }
      if (!away(e) || stopFlag) { delete d.job; save(p); throw stopFlag ? { stopped: true } : e; }   // asking again with the same id starts it once, so waiting here is safe
      status = e.offline ? 'Waiting for the internet' : 'Waiting for the AI computer'; drawWork(); await sleep(5000);
    }
  }
}
function take(p, d, r) {   // what the Mac did since last time goes into this browser's copy
  for (const x of r.steps || []) d.steps.push({ kind: x.kind, text: x.text });
  for (const k of Object.keys(r.files || {})) if (L.safeRel(k) === k && typeof r.files[k] === 'string') d.files[k] = r.files[k];
  for (const k of r.gone || []) delete d.files[k];
  if (Array.isArray(r.history)) d.history = r.history.slice(-30);
  if (r.st) d.state = { reads: Array.isArray(r.st.reads) ? r.st.reads : [], preview: r.st.preview || null };
  d.job.n = r.n; d.job.f = r.f; p.upd = Date.now();
  return save(p);
}
async function follow(p, d, back) {
  let told = false, beat = 0, first = true, bad = 0, at = -1;
  for (;;) {
    if (Date.now() - beat > BEAT_MS) { beat = Date.now(); mark(p, ''); }
    if (stopFlag && !told) { try { await api('POST', 'build/job/stop', { id: d.job.id }); told = true; } catch (e) { if (!away(e)) told = true; else if (++bad >= 3) throw { stopped: true }; } }
    let r;
    try { r = await api('GET', 'build/job?id=' + d.job.id + '&from=' + (d.job.n || 0) + '.' + (d.job.f || 0)); bad = 0; }
    catch (e) {
      if (e.status === 404) { delete d.job; save(p); throw new Error('This build is no longer on the AI computer. Ask again and it carries on with what is here.'); }
      if (!away(e)) throw e;
      onMac = false; status = e.offline ? 'Waiting for the internet' : 'Waiting for the AI computer'; drawThread(); await sleep(5000); continue;
    }
    const live = LIVE.includes(r.state);
    if (first) {
      first = false; if (r.secs > 0) since = Date.now() - r.secs * 1000;
      if (back) d.steps.push({ kind: 'ai', text: live ? 'Your AI computer kept building while this page was closed. It is still working.' : 'Your AI computer kept building while this page was closed. Here is what it did.' });
    }
    onMac = live; status = stopFlag && live ? 'Stopping' : r.status || (live ? 'Working' : 'Finishing');
    if (r.step !== at) { at = r.step; if (window.TaiGauge) window.TaiGauge.refresh(); }
    const kept = take(p, d, r);
    if (open === p) drawThread();
    if (!kept) throw new Error('This app could not be kept in this browser. It is still on your AI computer: make room, then open this page again.');
    if (r.more) continue;
    if (!live) { const id = d.job.id; d.asking = r.state === 'asking'; delete d.job; save(p); api('POST', 'build/job/have', { id }).catch(() => {}); return; }   // this browser has all of it: the Mac's copy can go
    await sleep(JOB_MS);
  }
}
async function work(p, text, resumeId, back) {
  open = p; busy = p.id; stopFlag = false; onMac = false; status = 'Starting'; clock(true); draw();
  const d = load(p);
  try {
    if (d.job && d.job.on) { await follow(p, d, back); if (text == null || stopFlag) return; }   // first everything of the build the Mac already has
    if (text != null) { if (d.asking && d.history.length && d.task) d.history[d.history.length - 1].result = ('The person answered: ' + text).slice(0, 300); else d.task = text.slice(0, 4000); d.asking = false; save(p); }
    if (await startJob(p, d)) await follow(p, d, false); else await loop(p, null, resumeId);
  }
  catch (e) { say(p, e && e.stopped ? 'ai' : 'error', e && e.stopped ? 'Stopped, as you asked.' : (e && e.message) || 'Something went wrong. Try again.'); }
  finally { if (!d.job) unmark(); busy = null; status = ''; stopFlag = false; onMac = false; clock(false); p.upd = Date.now(); save(p); draw(); }   // a build still on the Mac stays written down: the next visit fetches it
}
// The page was closed in the middle of a build (a phone does that when you leave the browser): carry on by itself.
function resume() {
  const m = get(RUN, null); if (!m || !m.pid || busy) return;
  if (Date.now() - (m.t || 0) < STALE_MS) { setTimeout(resume, STALE_MS); return; }   // another tab may still be building it: look again later
  const p = list.find(x => x.id === m.pid); if (!p || !(load(p).task || load(p).job)) { unmark(); return; }
  if (!load(p).job) say(p, 'ai', 'The page was closed while I was building. Carrying on where I stopped.');
  work(p, null, m.id || '', true);
}
async function send() {
  const t = draft.trim();
  if (busy) { if (open && busy === open.id) { stopFlag = true; status = 'Stopping'; drawWork(); } return; }
  if (!t) return;
  let p = open;
  const m = get(RUN, null), o = m && list.find(x => x.id === m.pid);
  if (o && o !== p && load(o).job) { say(o, 'ai', 'This app was still being built on your AI computer. Here it is. Ask for the next one after it.'); return work(o, null, '', false); }   // one build at a time: first fetch the one the Mac has
  if (!p) { p = { id: 'a' + Date.now().toString(36), name: t.split('\n')[0].slice(0, 40).trim() || 'My app', upd: Date.now() }; list.unshift(p); }
  else { list = [p].concat(list.filter(x => x !== p)); }
  draft = ''; open = p; say(p, 'you', t); p.upd = Date.now(); save(p);
  await work(p, t, '');
}

// ----- showing the app: a locked frame; what the app remembers is kept in this browser under its own key -----
const inJs = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const aid = saved => '<script>(function(S){function mem(m,keep){function tell(){if(keep)try{parent.postMessage({myCode:JSON.stringify(m)},"*")}catch(e){}}return{getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null},setItem:function(k,v){m[String(k)]=String(v);tell()},removeItem:function(k){delete m[String(k)];tell()},clear:function(){m={};tell()},key:function(i){var a=Object.keys(m);return i<a.length?a[i]:null},get length(){return Object.keys(m).length}}}' +
  '[["localStorage",S||{},true],["sessionStorage",{},false]].forEach(function(x){try{window[x[0]].getItem("x")}catch(e){try{Object.defineProperty(window,x[0],{configurable:true,value:mem(x[1],x[2])})}catch(e2){}}})})(' + inJs(saved || {}) + ')<\/script>';
function forView(html, saved) { const m = /<head(\s[^>]*)?>/i.exec(html) || /<html(\s[^>]*)?>/i.exec(html) || /^\s*<!doctype[^>]*>/i.exec(html), i = m ? m.index + m[0].length : 0; return html.slice(0, i) + aid(saved) + html.slice(i); }
function whole(p) { const d = load(p); return L.inline(d.files, L.entry(d.files, d.state.preview)); }
function view(p) {
  const html = whole(p); if (html == null) return;
  const v = document.createElement('div'); v.className = 'view'; v.id = 'view'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', p.name);
  v.innerHTML = '<div class="top"><button class="back" id="vclose" type="button">Close</button><h1>' + esc(p.name) + '</h1></div>';
  const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals'); f.title = p.name; f.srcdoc = forView(html, get('data.' + p.id, {}));
  v.appendChild(f); document.body.appendChild(v);
  const keep = e => { const s = e.source === f.contentWindow && e.data && e.data.myCode; if (typeof s === 'string' && s.length <= 200000) { try { put('data.' + p.id, JSON.parse(s)); } catch (x) { /* not ours */ } } };
  const close = () => { removeEventListener('message', keep); removeEventListener('keydown', key); v.remove(); const b = $('#openApp'); if (b) b.focus(); };
  const key = e => { if (e.key === 'Escape') close(); };
  addEventListener('message', keep); addEventListener('keydown', key); $('#vclose').onclick = close; $('#vclose').focus();
}
function download(p) {
  const html = whole(p); if (html == null) return;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' })); a.download = (p.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'my app') + '.html';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ----- the page -----
function shell(title, sub, back) {
  app.innerHTML = '<div class="top">' + back + STAR + '<h1>' + esc(title) + '<small>' + esc(sub) + '</small></h1></div><main><div class="wrap" id="body"></div></main>' +
    '<div class="comp"><div class="box"><textarea id="in" rows="1" maxlength="4000" aria-label="' + esc(open ? 'Say what to change or add' : 'What do you want to build?') + '" placeholder="' + esc(open ? 'Say what to change or add' : 'What do you want to build?') + '"></textarea><span class="micsec" id="micSec" role="status" hidden></span><button class="mic" id="mic" type="button" aria-label="Speak instead of typing" title="Speak instead of typing" hidden>' + MIC + '</button><button class="send" id="send" type="button"></button></div>' +
    '<p>The AI can make mistakes. Your apps are kept in this browser on this device. Your AI computer holds a copy only while it builds.</p></div>' + tabsHtml();
  const ab = $('[data-lkapps]'); if (ab) ab.onclick = () => { const a = appBridge(); if (a) { try { a.showApps(); } catch (e) { /* the app is closing */ } } };
  tellApp();
  // "Mac: Free / Busy" gauge, the same one the chat page has (owner, Dec 30 2026: on this page you could not tell if the AI was working or how busy it is).
  // Its holder is made once and put back into the top bar after every redraw, so the gauge keeps its state and its timers.
  if (window.TaiGauge) { if (!ghold) { ghold = document.createElement('div'); ghold.className = 'ghold'; window.TaiGauge.mount({ api, top: ghold }); } $('.top').appendChild(ghold); }
  const ta = $('#in'); ta.value = draft;
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; };
  ta.oninput = () => { draft = ta.value; grow(); drawSend(); };
  ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
  $('#send').onclick = send; $('#mic').onclick = mic; grow(); drawSend(); drawMic();
}
// ----- speak instead of typing (Dec 30 2026, owner: "there is no voice chat icon"), the same two ways as the chat page -----
// 1. the browser's own speech recognition (Chrome, Edge, Safari, Android): words appear as you speak.  2. where that is missing (Firefox, some app
// screens): record, and the owner's AI computer turns it into text (/speech.js + /api/tai/transcribe). Nothing is sent by itself: the words go into
// the box and the person presses Send.
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21M8.5 21h7"/></svg>';
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, pcRec = null, pcOk = false, micNote = '';
const micLang = () => { try { return localStorage.getItem('tai.micLang') || 'en-US'; } catch (e) { return 'en-US'; } };   // the language picked on the chat page
const heard = t => { const ta = $('#in'); if (!ta) { draft = t; return; } ta.value = t; ta.dispatchEvent(new Event('input')); };
function drawMic() {
  const b = $('#mic'), s = $('#micSec'); if (!b) return;
  const on = !!(rec || pcRec); b.hidden = !(SR || pcOk); b.classList.toggle('on', on); b.disabled = micNote === 'Working\u2026';
  b.setAttribute('aria-label', on ? 'Stop listening' : 'Speak instead of typing'); if (s) { s.hidden = !micNote; s.textContent = micNote; }
}
function micSay(text) { if (open) { say(open, 'error', text); } else { micNote = text; drawMic(); setTimeout(() => { if (micNote === text) { micNote = ''; drawMic(); } }, 6000); } }
async function mic() {
  if (rec) { rec.stop(); return; }
  if (pcRec) {
    const r = pcRec; pcRec = null; micNote = 'Working\u2026'; drawMic();
    try { const w = await r.stop(), t = (await window.PCSpeech.send('/api/tai/transcribe', w.b64, '', micLang().slice(0, 2))).trim(); micNote = ''; if (t) heard((draft ? draft.replace(/\s*$/, ' ') : '') + t); else micSay('Nothing was heard. Try again, closer to the microphone.'); }
    catch (e) { micNote = ''; if (e.message !== 'cancelled') micSay(e.message); }
    drawMic(); const ta = $('#in'); if (ta) ta.focus(); return;
  }
  if (SR) {
    const base = draft ? draft.replace(/\s*$/, ' ') : ''; let done = '';
    rec = new SR(); rec.lang = micLang(); rec.continuous = true; rec.interimResults = true;
    rec.onresult = e => { let live = ''; for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) done += e.results[i][0].transcript; else live += e.results[i][0].transcript; } heard(base + done + live); };
    rec.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') micSay('Allow the microphone for trivedipos.com in your browser, then press the microphone again.'); else if (e.error !== 'no-speech' && e.error !== 'aborted') micSay('The microphone stopped: ' + e.error); };
    rec.onend = () => { rec = null; drawMic(); const ta = $('#in'); if (ta) ta.focus(); };
    try { rec.start(); } catch (e) { rec = null; micSay('The microphone could not start. Try again.'); }
    return drawMic();
  }
  try { pcRec = await window.PCSpeech.record({ onTick: s => { micNote = '\u25cf ' + window.PCSpeech.clock(s); drawMic(); }, onAuto: () => micSay('That is the 3-minute limit. Press the microphone to turn it into text.') }); micNote = '\u25cf 0:00'; }
  catch (e) { pcRec = null; micSay(e.message); }
  drawMic();
}
function drawSend() { const b = $('#send'); if (!b) return; const mine = busy && open && busy === open.id; b.innerHTML = mine ? STOP : UP; b.setAttribute('aria-label', mine ? 'Stop' : 'Send'); b.disabled = !mine && (!draft.trim() || !!busy); }
const waited = () => { const s = Math.max(0, Math.round((Date.now() - since) / 1000)); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; };
const workText = () => (status || 'Working') + (since ? ' · ' + waited() : '');
function drawWork() { const w = $('#work'); if (w) w.querySelector('span').textContent = workText(); }
function clock(on) { clearInterval(tick); tick = 0; since = on ? Date.now() : 0; if (on) tick = setInterval(drawWork, 1000); if (window.TaiGauge) window.TaiGauge.refresh(); }
function drawList() {
  shell('My code', 'Build your own apps', '<a class="back" href="/ai/">&larr; TrivediAI</a>');
  let h = '';
  if (ST.admin && ST.code) h += '<a class="card" href="/ai/code/">' + STAR + '<span><b>My real projects</b><small>Change the website and your apps (owner only)</small></span></a>';
  h += '<div class="lab">My code</div>';
  if (!list.length) h += '<p class="empty">Nothing yet. Say below what you want to build, for example: a tic tac toe game for two players, or a tip calculator. The AI writes the app here, and you can open it right away.</p>';
  h += list.map((p, i) => '<div style="display:flex;align-items:center"><button class="row" type="button" data-open="' + i + '"><span class="let">' + esc((p.name.trim()[0] || 'A').toUpperCase()) + '</span><span class="nm"><b>' + esc(p.name) + '</b><small>' + (busy === p.id ? 'The AI is working on it' : 'Open') + '</small></span></button>' +
    (busy === p.id ? '' : '<button class="del" type="button" data-del="' + i + '" aria-label="Delete ' + esc(p.name) + '">✕</button>') + '</div>').join('');
  $('#body').innerHTML = h;
  $('#body').onclick = e => {
    const o = e.target.closest('[data-open]'), x = e.target.closest('[data-del]');
    if (o) { open = list[+o.dataset.open]; draw(); }
    else if (x) { const p = list[+x.dataset.del]; if (confirm('Delete "' + p.name + '" and its files from this browser?')) { list = list.filter(q => q !== p); try { localStorage.removeItem(KEY + 'p.' + p.id); localStorage.removeItem(KEY + 'data.' + p.id); } catch (e2) { /* gone */ } saveIndex(); draw(); } }
  };
}
function drawThread() {
  const p = open, d = load(p), body = $('#body'); if (!body) return;
  const cls = { you: 'you', did: 'did', error: 'err', ask: 'ask' };
  let h = d.steps.map(s => '<div class="' + (cls[s.kind] || 'ai') + '">' + esc(s.text) + '</div>').join('');
  if (busy === p.id) h += '<div class="work" id="work" role="status"><i class="dot"></i><i class="dot"></i><i class="dot"></i><span>' + esc(workText()) + '</span></div>' + (onMac ? '<p class="hint" id="macNote">' + CLOSE_NOTE + '</p>' : '');
  else if (L.entry(d.files, d.state.preview)) h += '<div class="btns"><button class="btn sun" id="openApp" type="button">Open the app</button><button class="btn" id="dl" type="button">Download it</button></div><p class="hint">' + Object.keys(d.files).length + ' file' + (Object.keys(d.files).length === 1 ? '' : 's') + ' · Download gives you one .html file you can keep or send to someone.</p>';
  body.innerHTML = h;
  if ($('#openApp')) $('#openApp').onclick = () => view(p);
  if ($('#dl')) $('#dl').onclick = () => download(p);
  const m = $('main'); m.scrollTop = m.scrollHeight;
}
function draw() {
  if (open) { shell(open.name, 'Your own app', '<button class="back" id="back" type="button">&larr; My code</button>'); $('#back').onclick = () => { open = null; draw(); }; drawThread(); }
  else drawList();
}
function stop(msg, link) { app.innerHTML = '<div class="top"><a class="back" href="/ai/">&larr; TrivediAI</a>' + STAR + '<h1>My code</h1></div><main><div class="wrap"><p class="empty">' + esc(msg) + '</p>' + (link || '') + '</div></main>'; }

(async function boot() {
  try { ST = await api('GET', 'status'); }
  catch (e) { if (e.status === 401) { location.href = '/signin?next=' + encodeURIComponent('/ai/mycode/'); return; } stop(e.message || 'TrivediAI could not be reached. Try again.'); return; }
  if (!ST.can) return stop('TrivediAI is not turned on for your login. Ask the owner to turn it on.');
  if (!(ST.build && ST.build.allowed)) return stop('Coding is not turned on for your login. Ask the owner to turn on TrivediAI for you.');
  list = get('index', []).filter(p => p && p.id && p.name);
  addEventListener('beforeunload', e => { if (busy && !onMac) { e.preventDefault(); e.returnValue = ''; } });   // while the Mac builds by itself, closing is fine
  addEventListener('pagehide', () => { const m = get(RUN, null); if (busy && m) put(RUN, { ...m, t: 0 }); });   // this tab is going away: the next visit carries on at once
  draw();
  resume();
  if (!SR && window.PCSpeech && navigator.mediaDevices && window.MediaRecorder) window.PCSpeech.available('/api/tai/transcribe').then(can => { pcOk = !!can; drawMic(); }).catch(() => {});
})();
})();
