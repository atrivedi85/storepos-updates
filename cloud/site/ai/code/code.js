/* TrivediAI Code page (trivedipos.com/ai/code, Dec 16 2026): the site owner's code changes, kept apart from the regular chats.
   Server: cloud/src/ai.js (/api/tai/code*). The Mac (home/agent/code_agent.py) works on one change at a time, each on its own
   branch; several can be asked for at once and wait their turn. Nothing goes live until the owner presses "Make it live". */
(function () {
'use strict';
const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"/></svg>';
let ST = null, list = [], pick = null, job = null, filter = '', timer = null, shots = [];   // shots: screenshots for the next change (up to 6)
const PIECE = 4 * 1024 * 1024, PIC = /\.(jpe?g|png|heic|heif|webp|gif|bmp|tiff?)$/i;
try { filter = localStorage.getItem('tai.code.filter') || ''; } catch (e) { /* none */ }

async function api(method, path, body) {
  const r = await fetch('/api/tai/' + path, { method, credentials: 'same-origin', headers: body !== undefined ? { 'x-ld': '1', 'content-type': 'application/json' } : { 'x-ld': '1' }, body: body !== undefined ? JSON.stringify(body) : undefined });
  let d = {}; try { d = await r.json(); } catch (e) { /* not JSON */ }
  if (!r.ok || d.error) { const e = new Error(d.error || ('Error ' + r.status)); e.status = r.status; throw e; }
  return d;
}
const mmss = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const when = t => { if (!t) return ''; const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };
function status(c) {
  if (c.state === 'waiting') return ['work', 'Waiting its turn'];
  if (c.state === 'working') return ['work', 'Working'];
  if (c.state === 'review') return c.live === 'working' ? ['work', 'Sending'] : ['wait', 'Check it'];
  if (c.state === 'done' && c.live === 'pushed') return ['live', 'Live'];
  if (c.state === 'cancelled') return ['gone', c.live === 'discarded' ? 'Thrown away' : 'Cancelled'];
  return ['bad', 'Stopped'];
}

function shell() {
  app.innerHTML = `<div class="shell" id="sh"><aside class="side"><div class="brand"><span class="mark">${STAR}</span>TrivediAI Code</div>
      <button class="btn sun new" id="new">New change</button>
      <select class="pfilter" id="pf" aria-label="Show changes for"><option value="">All projects</option>${(ST.code.projects || []).map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>').join('')}</select>
      <div class="clist" id="list"></div>
      <div class="sfoot"><span id="stat"></span><span>${esc(ST.name || '')} · <a href="/account">My account</a> · <a href="/">Home</a></span></div></aside>
    <section class="main"><div class="top"><button class="btn line menu" id="menu" aria-label="Changes">Changes</button><h1 id="ttl">New change</h1></div>
      <div class="thread" id="thread"><div class="col" id="col"></div></div></section></div>`;
  $('#pf').value = filter;
  $('#pf').onchange = () => { filter = $('#pf').value; try { localStorage.setItem('tai.code.filter', filter); } catch (e) { /* none */ } drawList(); };
  $('#new').onclick = () => { pick = null; job = null; $('#sh').classList.remove('open'); drawList(); drawMain(); };
  $('#menu').onclick = () => $('#sh').classList.toggle('open');
  $('#list').onclick = e => { const b = e.target.closest('[data-id]'); if (!b) return; $('#sh').classList.remove('open'); open(b.dataset.id); };
  $('#col').addEventListener('click', onClick);
  $('#col').addEventListener('change', e => { if (e.target.matches('[data-mlang]')) try { localStorage.setItem('tai.micLang', e.target.value); } catch (err) { /* none */ } });
  const on = ST.code && ST.code.ready;
  $('#stat').innerHTML = '<i class="dot' + (on ? '' : ' off') + '"></i>' + (on ? 'Ready · ' + esc((ST.code.model || '').replace(/:latest$/, '')) : esc(ST.code ? ST.code.why || 'Not ready' : 'Not ready'));
}
function drawList() {
  const rows = list.filter(c => !filter || c.project === filter);
  $('#list').innerHTML = rows.length ? rows.map(c => { const [k, t] = status(c); return '<button type="button" class="citem' + (c.id === pick ? ' on' : '') + '" data-id="' + esc(c.id) + '"><span class="t">' + esc(c.ask) + '</span><span class="m"><span class="st ' + k + '">' + t + '</span>' + esc(c.projectName) + ' · ' + esc(when(c.made)) + '</span></button>'; }).join('')
    : '<p class="hint" style="color:#9aa6c8;padding:10px">' + (filter ? 'No changes for this project yet.' : 'No changes yet.') + '</p>';
}
function drawMain() {
  const col = $('#col');
  if (!pick) {
    $('#ttl').textContent = 'New change';
    const busy = list.filter(c => c.state === 'waiting' || c.state === 'working').length;
    col.innerHTML = '<form class="newc" id="nf"><h2>What should change?</h2><p>The AI on your Mac makes the change in its own copy of the code, runs the safety tests, and waits for you. Nothing goes live until you press <b>Make it live</b>.' + (busy ? ' ' + busy + ' change' + (busy > 1 ? 's are' : ' is') + ' already in line; this one waits its turn.' : '') + '</p>' +
      (ST.code.ready ? '' : '<p class="err">' + esc(ST.code.why || 'Code mode is not ready on the Mac yet.') + '</p>') +
      '<label>Project<select id="np" required><option value="">Pick one</option>' + (ST.code.projects || []).map(p => '<option value="' + esc(p.id) + '"' + (p.id === filter ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select></label>' +
      '<label for="na"><span class="lrow">Say it in plain words' + micBar('na') + '</span><textarea id="na" required minlength="8" maxlength="4000" placeholder="For example: on the Hotel Desk home page, make the Check-in button green"></textarea></label>' +
      '<div class="shots" id="shots"></div>' +
      '<div class="row"><button class="btn dark" type="submit"' + (ST.code.ready ? '' : ' disabled') + '>Start this change</button>' + (ST.code.vision ? '<button type="button" class="btn line" id="addShot">Add screenshots</button><input type="file" id="shotFile" accept="image/*" multiple hidden>' +
        '<button type="button" class="btn line cam" id="camShot" aria-label="Take a photo" title="Take a photo with the camera"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13" r="3.5"/></svg><span>Take a photo</span></button><input type="file" id="camFile" accept="image/*" capture="environment" hidden>' : '') +
      '<span class="hint">' + (ST.code.vision ? 'You can also paste a screenshot (Cmd+V) or drop it here. ' : 'Screenshots work once the picture reader is installed on the Mac (file 20). ') + 'You can start another change while this one works.</span></div></form>';
    drawShots();
    if (ST.code.vision) {
      $('#addShot').onclick = () => $('#shotFile').click();
      $('#shotFile').onchange = () => { addShots([...$('#shotFile').files]); $('#shotFile').value = ''; };
      $('#camShot').onclick = () => $('#camFile').click();
      $('#camFile').onchange = () => { addShots([...$('#camFile').files]); $('#camFile').value = ''; };
      const f = $('#nf'); f.onpaste = e => { const fs = [...(e.clipboardData || {}).files || []].filter(x => /^image\//.test(x.type)); if (fs.length) { e.preventDefault(); addShots(fs); } };
      f.ondragover = e => { e.preventDefault(); f.classList.add('drop'); }; f.ondragleave = () => f.classList.remove('drop');
      f.ondrop = e => { e.preventDefault(); f.classList.remove('drop'); addShots([...e.dataTransfer.files]); };
      $('#shots').onclick = e => { const b = e.target.closest('[data-unshot]'); if (b) { const x = shots.splice(Number(b.dataset.unshot), 1)[0]; if (x) URL.revokeObjectURL(x.url); drawShots(); } };
    }
    $('#nf').onsubmit = async e => {
      e.preventDefault(); const project = $('#np').value, ask = $('#na').value.trim(); if (!project) { $('#np').focus(); return; } if (ask.length < 8) { $('#na').focus(); return; }
      const b = $('#nf button[type=submit]'); b.disabled = true;
      const sent = shots.slice();
      try {
        const r = await api('POST', 'code', { project, ask, shots: sent.length });
        if (sent.length) { b.textContent = 'Sending screenshots…'; for (const [i, x] of sent.entries()) await upload('code/upload?job=' + encodeURIComponent(r.job.id) + '&kind=shot' + (i + 1), x.file); await api('POST', 'code/start', { job: r.job.id }); }
        shots.forEach(x => URL.revokeObjectURL(x.url)); shots = []; await refresh(); open(r.job.id);
      } catch (err) { alert(err.message); b.disabled = false; b.textContent = 'Start this change'; }
    };
    return;
  }
  if (!job) { col.innerHTML = '<p class="boot">Loading…</p>'; return; }
  const j = job, id = esc(j.id), act = [];
  $('#ttl').textContent = j.projectName || 'Change';
  let body = (j.history || []).map(h => '<div class="past"><p class="asked">' + esc(h.ask) + '</p>' + (h.more || []).map(t => '<p class="asked more">' + esc(t) + '</p>').join('') +
      '<p class="pastsum"><span class="st ' + (h.live === 'pushed' ? 'live' : 'gone') + '">' + (h.live === 'pushed' ? 'Live' + (h.sha ? ' · ' + esc(h.sha) : '') : h.live === 'discarded' ? 'Thrown away' : 'Not finished') + '</span> ' + esc(h.summary || h.error || '') + '</p></div>').join('') +
    '<span class="ptag">' + esc(j.projectName) + ' · asked ' + esc(when(j.made)) + (j.shots ? ' · ' + j.shots + ' screenshot' + (j.shots > 1 ? 's' : '') : '') + '</span><p class="asked">' + esc(j.ask) + '</p>' + (j.more || []).map(t => '<p class="asked more">' + esc(t) + '</p>').join('') +
    ((j.seen || []).length ? '<details class="seen"><summary>What the picture reader saw in your screenshot' + (j.seen.length > 1 ? 's' : '') + '</summary>' + j.seen.map((t, i) => '<p><b>Screenshot ' + (i + 1) + ':</b> ' + esc(t) + '</p>').join('') + '</details>' : '');
  const steps = (j.steps || []).slice(-6).map(t => '<li>' + esc(t) + '</li>').join('');
  if (j.state === 'review') {
    const tests = j.testsOk === true ? '<span class="ok">Safety tests passed</span>' : j.testsOk === false ? '<span class="bad">Safety tests failed</span>' : '<span class="na">Tests not run on the Mac (GitHub runs them before publishing)</span>';
    body += '<div class="code-out"><p class="sum">' + esc(j.summary || 'The change is ready.') + '</p>' + (j.projectNote ? '<p class="hint">' + esc(j.projectNote) + '</p>' : '') + looks(j) +
      '<div class="cfiles"><b>Files changed</b><ul>' + (j.changes || []).slice(0, -1).map(f => '<li><code>' + esc(f.split('|')[0].trim()) + '</code><span>' + esc((f.split('|')[1] || '').trim()) + '</span></li>').join('') + '</ul></div>' +
      '<p class="tests">' + tests + '</p>' + (j.testsOk === false && j.tests ? '<pre class="tlog">' + esc(j.tests) + '</pre>' : '') +
      '<details class="diff"' + (j.diffOpen ? ' open' : '') + '><summary data-diff>Show the exact changes</summary><pre>' + (j.diff ? diffHtml(j.diff) : 'Loading…') + '</pre></details>' +
      (j.error ? '<p class="err">' + esc(j.error) + '</p>' : '') +
      '<label class="more" for="more"><span class="lrow">Ask for more changes to this' + micBar('more') + '</span><textarea rows="2" id="more" placeholder="For example: also make the text bigger"></textarea></label></div>';
    if (j.live === 'working') body += '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + esc(j.note || 'Working') + '…</b></div>';
    else act.push('<button type="button" class="btn sun sm" data-act="live">Make it live</button>', '<button type="button" class="btn line sm" data-act="more">Send more changes</button>', '<button type="button" class="btn line sm" data-act="discard">Throw it away</button>');
  } else if (j.state === 'done' && j.live === 'pushed') {
    body += '<p class="sum"><b>Sent to GitHub' + (j.sha ? ' (' + esc(j.sha) + ')' : '') + '.</b> ' + esc(j.summary || '') + '</p><p class="hint">GitHub runs the safety tests and puts it live in about 2 minutes. If a test fails, the website stays as it was.</p>' + '<label class="more" for="more"><span class="lrow">Keep going: ask for the next change' + micBar('more') + '</span><textarea rows="2" id="more" placeholder="For example: now make the buttons dark too"></textarea></label>';
    act.push('<button type="button" class="btn dark sm" data-act="more">Send</button>');
  } else if (j.state === 'cancelled') {
    body += '<p class="hint">' + (j.live === 'discarded' ? 'Thrown away. Nothing was changed on the website.' : 'Cancelled. Nothing was changed on the website.') + '</p>' + '<label class="more" for="more"><span class="lrow">Keep going: ask for the next change' + micBar('more') + '</span><textarea rows="2" id="more" placeholder="For example: now make the buttons dark too"></textarea></label>';
    act.push('<button type="button" class="btn dark sm" data-act="more">Send</button>');
  } else if (j.state === 'failed') {
    body += '<p class="err">' + esc(j.error || 'It stopped with a problem.') + '</p>' + (steps ? '<ul class="steps">' + steps + '</ul>' : '') + '<label class="more" for="more"><span class="lrow">Keep going: ask for the next change' + micBar('more') + '</span><textarea rows="2" id="more" placeholder="For example: now make the buttons dark too"></textarea></label>';
    act.push('<button type="button" class="btn dark sm" data-act="more">Send</button>', '<button type="button" class="btn line sm" data-act="again">Ask again</button>');
  } else {
    const el = j.started ? Date.now() - j.started : 0;
    body += '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + (j.state === 'waiting' ? (j.ahead ? 'Waiting for ' + j.ahead + ' job' + (j.ahead > 1 ? 's' : '') + ' ahead of it' : 'Starting…') : 'Working on ' + esc(j.projectName || 'your project') + '…') + '</b>' + (j.state === 'working' && el ? '<span class="tm">' + mmss(el) + ' · usually 3 to 15 min</span>' : '') + '</div>' +
      (steps ? '<ul class="steps">' + steps + '</ul>' : '') + '<p class="hint">You can close this page or start another change. This one waits on the Mac for you to check it.</p>';
    act.push('<button type="button" class="btn line sm" data-act="cancel">Cancel</button>');
  }
  const typing = document.activeElement && document.activeElement.id === 'more' ? document.activeElement.value : null;
  col.innerHTML = '<div class="msg ai"><div class="bub media codebub">' + body + (act.length ? '<div class="acts">' + act.join('') + '</div>' : '') + '</div>' + (j.model ? '<div class="meta">' + esc(j.model.replace(/:latest$/, '')) + ' on the Mac</div>' : '') + '</div>';
  if (typing !== null && $('#more')) { $('#more').value = typing; $('#more').focus(); }
}
function addShots(files) {
  for (const f of files) {
    if (!(/^image\//.test(f.type) || PIC.test(f.name || ''))) { alert((f.name || 'That file') + ' is not a picture.'); continue; }
    if (shots.length >= 6) { alert('Up to 6 screenshots for one change.'); break; }
    if (f.size > 40 * 1024 * 1024) { alert((f.name || 'That picture') + ' is too big (40 MB at most).'); continue; }
    shots.push({ file: f.name ? f : new File([f], 'screenshot.png', { type: f.type || 'image/png' }), url: URL.createObjectURL(f) });
  }
  drawShots();
}
// "How it looks": before and after pictures the Mac took of the pages this change touched (sample data, never the real data).
function looks(j) {
  const v = (j.views || []).filter(x => x.after);
  if (!v.length) return j.viewsWhy ? '<p class="hint">' + esc(j.viewsWhy) + '</p>' : '';
  const src = (side, i) => '/api/tai/code/view?job=' + encodeURIComponent(j.id) + '&kind=' + side + (i + 1) + '&v=' + (j.more || []).length;
  return '<div class="looks"><b>How it looks</b><span class="hint">Pictures taken on your Mac with made-up sample data. Click a picture to see it full size.</span>' +
    (j.views || []).map((x, i) => !x.after ? '' : '<div class="look"><span class="lurl">' + esc(x.url) + '</span><div class="pair">' +
      (x.before ? '<a href="' + src('before', i) + '" target="_blank" rel="noopener"><span>Before</span><img loading="lazy" src="' + src('before', i) + '" alt="' + esc(x.url) + ' before the change"></a>' : '') +
      '<a href="' + src('after', i) + '" target="_blank" rel="noopener"><span>After</span><img loading="lazy" src="' + src('after', i) + '" alt="' + esc(x.url) + ' after the change"></a></div>' +
      (x.error ? '<p class="hint">The page showed an error: ' + esc(x.error) + '</p>' : '') + '</div>').join('') + '</div>';
}
function drawShots() {
  const el = $('#shots'); if (!el) return;
  el.innerHTML = shots.map((x, i) => '<span class="shot"><img src="' + esc(x.url) + '" alt="Screenshot ' + (i + 1) + '"><button type="button" data-unshot="' + i + '" aria-label="Remove screenshot ' + (i + 1) + '">✕</button></span>').join('');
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
  if (e.target.closest('[data-diff]')) {
    setTimeout(() => { if (job) job.diffOpen = !!e.target.closest('details').open; }, 0);
    if (job && !job.diff) { try { const r = await api('GET', 'code/job?diff=1&job=' + encodeURIComponent(job.id)); job.diff = r.job.diff || '(no changes)'; } catch (err) { job.diff = 'Could not load the changes: ' + err.message; } job.diffOpen = true; drawMain(); }
    return;
  }
  const b = e.target.closest('[data-act]'); if (!b || !job) return;
  const act = b.dataset.act, jid = job.id;
  if (act === 'again') { pick = null; job = null; drawMain(); $('#np').value = list.find(c => c.id === jid).project; $('#na').value = list.find(c => c.id === jid).ask; return; }
  if (act === 'cancel') { if (!confirm('Cancel this change?')) return; try { await api('POST', 'code/cancel', { job: jid }); } catch (err) { alert(err.message); } return refresh(true); }
  let more = '';
  if (act === 'more') { more = ($('#more') || {}).value ? $('#more').value.trim() : ''; if (more.length < 4) { $('#more').focus(); return; } }
  if (act === 'discard' && !confirm('Throw this change away? Nothing on the website changes.')) return;
  if (act === 'live' && !confirm(job.testsOk === false ? 'The safety tests failed, so GitHub will not publish it. Send it anyway?' : 'Put this change live on trivedipos.com?')) return;
  b.disabled = true;
  try { const r = await api('POST', 'code/act', { job: jid, act, ask: more }); job = Object.assign(r.job, { diff: '', diffOpen: false }); } catch (err) { alert(err.message); }
  await refresh(true);
}
async function open(id) { pick = id; job = null; drawList(); drawMain(); await loadJob(); }
async function loadJob() {
  if (!pick) return;
  try { const r = await api('GET', 'code/job?job=' + encodeURIComponent(pick)); const keep = job && job.id === r.job.id ? { diff: job.diff, diffOpen: job.diffOpen } : {}; job = Object.assign(r.job, keep); }
  catch (e) { job = { id: pick, state: 'failed', error: e.message }; }
  drawMain();
}
async function refresh(withJob) {
  try { const r = await api('GET', 'code/list'); list = r.changes || []; } catch (e) { /* next time */ }
  drawList(); if (withJob) await loadJob(); else if (!pick && !$('#nf')) drawMain();   // never rebuild the New change form while it is open: that wiped what he typed
}
function tick() {
  clearTimeout(timer);
  const live = list.some(c => c.state === 'waiting' || c.state === 'working' || c.live === 'working') || (job && (job.state === 'waiting' || job.state === 'working' || job.live === 'working'));
  timer = setTimeout(async () => { if (!document.hidden) { await refresh(false); const j = job; if (pick && j && (j.state === 'waiting' || j.state === 'working' || j.live === 'working' || list.some(c => c.id === pick && (c.state !== j.state || c.live !== j.live)))) await loadJob(); } tick(); }, live ? 3000 : 20000);
}
function noAccess() {
  document.title = 'No access · TrivediAI Code';
  app.innerHTML = '<div class="intro"><div class="itop"><a class="sp" href="/"><span class="mark">' + STAR + '</span>TrivediAI</a><a href="/">Trivedi POS home</a></div><div class="ibody one"><div><h1>You don\'t have access to this page.</h1><p class="lead">TrivediAI Code is only for the site owner.</p><a class="btn sun" href="/">Go to the home page</a></div></div></div>';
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
