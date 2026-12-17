/* TrivediAI chat page (trivedipos.com/ai). Server: cloud/src/ai.js (/api/tai/*). Chats are saved in the person's own account
   (/api/tai/chats*, Dec 16 2026), so they show on every computer and phone they sign in on. Older chats kept in this browser are
   moved into the account once. */
(() => {
'use strict';
const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"/></svg>';
const CK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
let ST = null, chats = [], cur = null, busy = null, KEY = 'tai.chats';
let mode = 'chat', picked = false, attach = null, shape = 'auto', secs = 5;   // pictures and video (site owner): what the next message makes
const PIECE = 4 * 1024 * 1024, PIC = /\.(jpe?g|jfif|png|webp|heic|heif|avif|gif|bmp|tiff?)$/i, VID = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;
const fileUrl = (job, kind, dl) => '/api/tai/file?job=' + encodeURIComponent(job) + (kind === 'source' ? '&kind=source' : '') + (dl ? '&dl=1' : '');
const mmss = ms => { const t = Math.max(0, Math.round(ms / 1000)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
const mediaOn = () => !!(ST && ST.media);   // pictures and video; the Ad button also needs ST.ad (adOn)
const adOn = () => mediaOn() && !!ST.ad;
const codeOn = () => mediaOn() && !!(ST.admin && ST.code);   // Code mode: the site owner asks the Mac AI to change one of his projects

async function api(method, path, body) {
  const r = await fetch('/api/tai/' + path, { method, credentials: 'same-origin', headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let d = {}; try { d = await r.json(); } catch (e) { /* none */ }
  if (!r.ok) throw Object.assign(new Error(d.error || 'Error ' + r.status), { status: r.status }); return d;
}
// A chat is { id, title, upd, msgs }; msgs is null until the chat is opened (then it is fetched from the account).
const fixMsgs = msgs => { for (const m of msgs || []) { if (m.src && /^blob:/.test(m.src.local || '')) m.src.local = ''; if (m.wait) { m.wait = false; if (!m.content && !m.error) m.error = 'The answer was cut off when the page closed. Ask again.'; } if (m.media && m.media.state === 'uploading') { m.media.state = 'failed'; m.media.error = 'The upload was cut off when the page closed. Try again.'; } } return msgs; };
const cleanMsgs = msgs => JSON.parse(JSON.stringify(msgs, (k, v) => (k === 'diff' || k === 'diffOpen' || k === 'pct' || (k === 'local' && /^blob:/.test(v || '')) ? undefined : v)));
const saved = {};             // chat id -> what the account holds now (to send only chats that changed)
let saveT = null, saving = false, saveErr = '';
async function load() {
  try { const r = await api('GET', 'chats'); chats = (r.chats || []).map(c => ({ id: c.id, title: c.title, upd: c.upd, msgs: null })); }
  catch (e) { chats = []; saveErr = 'Your saved chats could not be loaded (' + e.message + '). Reload the page to try again.'; }
  let old = []; try { old = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { /* none */ }
  if (Array.isArray(old) && old.length && !saveErr) {      // chats from before they were saved in the account: move them in, once
    for (const c of old.reverse()) if (c && c.id && Array.isArray(c.msgs) && !chats.some(x => x.id === c.id)) chats.unshift({ id: c.id, title: title(c), msgs: fixMsgs(c.msgs), moved: true });
    save(true);
  }
}
async function openChat(c) {
  if (!c.msgs) {
    try { const r = await api('GET', 'chats/one?id=' + encodeURIComponent(c.id)); c.msgs = fixMsgs(r.msgs || []); saved[c.id] = JSON.stringify(cleanMsgs(c.msgs)); }
    catch (e) { alert(e.message); return; }
  }
  cur = c; drawChats(); drawThread(); if (mediaOn()) watch();
}
function save(now) { clearTimeout(saveT); saveT = setTimeout(flush, now ? 0 : 700); }
async function flush() {
  if (saving) return save();
  saving = true;
  try {
    for (const c of chats) {
      if (!c.msgs || !c.msgs.length) continue;
      const body = cleanMsgs(c.msgs), j = JSON.stringify(body);
      if (saved[c.id] === j) continue;
      await api('POST', 'chats/save', { id: c.id, title: title(c).slice(0, 120), msgs: body });
      saved[c.id] = j; c.moved = false;
    }
    if (!chats.some(c => c.moved)) try { localStorage.removeItem(KEY); } catch (e) { /* none */ }
    if (saveErr) { saveErr = ''; drawStatus(); }
  } catch (e) { saveErr = 'Not saved to your account yet (' + e.message + '). Trying again…'; drawStatus(); setTimeout(() => save(), 10000); }
  saving = false;
}
addEventListener('pagehide', () => { for (const c of chats) { if (!c.msgs || !c.msgs.length) continue; const body = cleanMsgs(c.msgs), j = JSON.stringify(body); if (saved[c.id] !== j && j.length < 60000) fetch('/api/tai/chats/save', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'x-ld': '1', 'content-type': 'application/json' }, body: JSON.stringify({ id: c.id, title: title(c).slice(0, 120), msgs: body }) }); } });

/* ----- answer text -> safe HTML: code blocks with a Copy button, `code`, **bold**, headings, lists ----- */
function inline(s) { return esc(s).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>'); }
function md(text) {
  const out = [], parts = String(text).split(/```/);
  parts.forEach((part, i) => {
    if (i % 2) { const nl = part.indexOf('\n'), lang = nl >= 0 ? part.slice(0, nl).trim().slice(0, 20) : '', code = (nl >= 0 ? part.slice(nl + 1) : part).replace(/\n$/, '');
      out.push('<div class="code"><div class="bar"><span>' + esc(lang || 'code') + '</span><button type="button" data-copy>Copy</button></div><pre><code>' + esc(code) + '</code></pre></div>'); return; }
    let list = null; const flush = () => { if (list) { out.push('<' + list.t + '>' + list.items.map(x => '<li>' + x + '</li>').join('') + '</' + list.t + '>'); list = null; } };
    for (const blk of part.split(/\n{2,}/)) {
      const lines = blk.split('\n').filter(l => l.trim()); if (!lines.length) continue; let para = [];
      const endP = () => { if (para.length) { out.push('<p>' + para.join('<br>') + '</p>'); para = []; } };
      for (const l of lines) {
        let m;
        if ((m = /^\s{0,3}#{1,4}\s+(.*)$/.exec(l))) { endP(); flush(); out.push('<h3>' + inline(m[1]) + '</h3>'); }
        else if ((m = /^\s*[-*•]\s+(.*)$/.exec(l))) { endP(); if (!list || list.t !== 'ul') { flush(); list = { t: 'ul', items: [] }; } list.items.push(inline(m[1])); }
        else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(l))) { endP(); if (!list || list.t !== 'ol') { flush(); list = { t: 'ol', items: [] }; } list.items.push(inline(m[1])); }
        else { flush(); para.push(inline(l)); }
      }
      endP();
    }
    flush();
  });
  return out.join('');
}

/* ----- signed in, but TrivediAI is not turned on for this login (signed out goes straight to the sign-in page) ----- */
function noAccess() {
  document.title = 'No access · TrivediAI';
  app.innerHTML = `<div class="intro"><div class="itop"><a class="sp" href="/"><span class="mark">${STAR}</span>TrivediAI</a><a href="/">Trivedi POS home</a></div>
    <div class="ibody one"><div><h1>You don\'t have access to this page.</h1>
      <p class="lead">TrivediAI is not turned on for your login. If you need it, ask the owner to turn it on for you in People and logins.</p>
      <a class="btn sun" href="/">Go to the home page</a></div></div></div>`;
}

/* ----- the chat ----- */
const title = c => (c.msgs ? (c.msgs.find(m => m.role === 'user') || {}).content : c.title) || 'New chat';
function shell() {
  app.innerHTML = `<div class="shell" id="sh"><aside class="side"><div class="brand"><span class="mark">${STAR}</span>TrivediAI</div>
      <button class="btn sun new" id="new">New chat</button><div class="chats" id="chats"></div>
      <div class="sfoot"><span id="stat"></span><span>${esc(ST.name || '')} · <a href="/account">My account</a> · <a href="/">Home</a></span></div></aside>
    <section class="main"><div class="top"><button class="btn line menu" id="menu" aria-label="Chats">Chats</button><h1 id="ttl"></h1><select id="model" aria-label="AI model"></select></div>
      <div class="thread" id="thread"><div class="col" id="col"></div></div>
      <div class="compose">${mediaOn() ? `<div class="modes" id="modes"><div class="seg" role="radiogroup" aria-label="What to make">${[['chat', 'Chat'], ['image', 'Picture'], ['video', 'Video']].concat(adOn() ? [['ad', 'Ad']] : []).concat(codeOn() ? [['code', 'Code']] : []).map(([k, t]) => '<button type="button" role="radio" data-mode="' + k + '">' + t + '</button>').join('')}</div>
          <label class="opt" id="shapeL">Shape <select id="shape"><option value="auto">Automatic</option><option value="wide">Wide</option><option value="square">Square</option><option value="tall">Tall (phone)</option></select></label>
          <label class="opt" id="secsL">Length <select id="secs"><option value="3">3 seconds</option><option value="5">5 seconds</option><option value="8">8 seconds</option><option value="10">10 seconds</option><option value="15">15 seconds</option><option value="20">20 seconds</option><option value="30">30 seconds</option><option value="45">45 seconds</option><option value="60">1 minute</option></select></label>
          <span class="adopts" id="adOpts"><label class="opt">Shape <select id="adShape"><option value="tall">Tall (phone)</option><option value="wide">Wide</option><option value="square">Square</option></select></label>
          <label class="opt">Length <select id="adLen"><option value="15">About 15 s</option><option value="30">About 30 s</option><option value="60">About 1 min</option><option value="90">About 1½ min</option></select></label>
          <label class="opt">Voice <select id="adVoice"><option value="woman">AI voice, woman</option><option value="man">AI voice, man</option><option value="upload">My recording</option><option value="none">No voice</option></select></label>
          <button type="button" class="btn line sm" id="kitBtn">Brand kit</button></span>
          ${codeOn() ? '<span class="adopts" id="codeOpts"><label class="opt">Project <select id="codeProj"><option value="">Pick one</option>' + (ST.code.projects || []).map(x => '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>').join('') + '</select></label></span>' : ''}</div>` : ''}
        <div class="att" id="att" hidden></div>
        <dialog class="kit" id="kit" aria-labelledby="kitT"><form method="dialog" class="kitbox"><h2 id="kitT">Brand kit</h2><p class="hint">Saved on the Mac and put on every ad.</p>
          <div class="ksite"><label for="siteUrl"><b>Your website</b><span>We take your logo, name, phone, address and photos from it.</span></label><div class="krow2"><input id="siteUrl" type="url" inputmode="url" placeholder="flyfast.in" autocomplete="url"><button type="button" class="btn dark sm" id="siteGo">Get from my website</button></div><div id="siteOut"></div></div>
          <div id="kitRows"></div><div class="acts"><button class="btn dark" value="close">Done</button></div></form></dialog>
        <form class="box" id="form">${mediaOn() ? '<button type="button" class="clip" id="clip" aria-label="Add a picture or video" title="Add a picture or video to change"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l8.6-8.6a3.7 3.7 0 015.2 5.2l-8.6 8.6a1.8 1.8 0 01-2.6-2.6l8-8"/></svg></button><input type="file" id="file" accept="image/*,video/*,.jpg,.jpeg,.jfif,.png,.heic,.heif,.webp,.mov,.mp4" hidden>' : ''}<textarea id="q" rows="1" placeholder="Ask TrivediAI anything" aria-label="Your question"></textarea><button class="btn dark" id="send" type="submit">Send</button></form>
      <p class="fine" id="fine">TrivediAI can be wrong. Check anything important. Your chats are saved in your account.</p></div></section></div>`;
  $('#new').onclick = () => { newChat(); $('#sh').classList.remove('open'); };
  $('#menu').onclick = () => $('#sh').classList.toggle('open');
  $('#form').onsubmit = e => { e.preventDefault(); busy ? stop() : send($('#q').value); };
  const q = $('#q'); q.oninput = () => { q.style.height = 'auto'; q.style.height = Math.min(220, q.scrollHeight) + 'px'; guess(); };
  if (mediaOn()) {
    $('#modes').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) { mode = b.dataset.mode; picked = true; drawModes(); } });
    $('#shape').onchange = () => { shape = $('#shape').value; }; $('#secs').value = String(secs); $('#secs').onchange = () => { secs = Number($('#secs').value); drawModes(); };
    $('#clip').onclick = () => { $('#file').accept = mode === 'ad' ? 'audio/*,video/*,.m4a,.mp3,.wav' : 'image/*,video/*,.jpg,.jpeg,.jfif,.png,.heic,.heif,.webp,.mov,.mp4'; $('#file').click(); };
    $('#kitBtn').onclick = openKit;
    $('#adVoice').onchange = () => { if ($('#adVoice').value !== 'upload' && attach && attach.audio) setAttach(null); drawModes(); };
    $('#kitRows').addEventListener('click', kitClick); $('#kitRows').addEventListener('change', kitPick);
    $('#siteGo').onclick = getSite; $('#siteUrl').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); getSite(); } };
    $('#siteOut').addEventListener('click', e => { if (e.target.closest('[data-sitedel]') && confirm('Forget what was taken from the website (details and photos)?')) api('POST', 'brand/delete', { kind: 'site' }).then(drawKit).catch(err => alert(err.message)); });
    $('#file').onchange = () => { const f = $('#file').files[0]; $('#file').value = ''; if (!f) return; if (mode === 'ad') { $('#adVoice').value = 'upload'; return setAttach({ file: f, name: f.name, audio: true }); } setAttach({ file: f, name: f.name, video: VID.test(f.name) || /^video\//.test(f.type) }); };
    $('#att').addEventListener('click', e => { if (e.target.closest('[data-unattach]')) setAttach(null); });
    drawModes();
  }
  q.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#form').requestSubmit(); } };
  $('#thread').addEventListener('click', e => { const ch = e.target.closest('[data-change]'); if (ch) { const m = findMedia(ch.dataset.change); if (m) { setAttach({ from: m.job, name: m.mode === 'video' ? 'the video above' : 'the picture above', video: m.mode === 'video', thumb: m.mode === 'image' ? fileUrl(m.job) : '' }); mode = m.mode; picked = true; drawModes(); $('#q').focus(); } return; }
    const ca = e.target.closest('[data-cancel]'); if (ca) { const m = findMedia(ca.dataset.cancel); if (m) api('POST', m.mode === 'ad' ? 'ad/cancel' : m.mode === 'code' ? 'code/cancel' : 'media/cancel', { job: m.job }).then(() => poll(m)).catch(err => alert(err.message)); return; }
    const cl = e.target.closest('[data-cact]'); if (cl) { const m = findMedia(cl.dataset.k); if (m) codeAct(m, cl.dataset.cact, cl); return; }
    const dv = e.target.closest('[data-cdiff]'); if (dv) { const m = findMedia(dv.dataset.cdiff); if (m) showDiff(m, dv); return; }
    const mk = e.target.closest('[data-make]'); if (mk) { const m = findMedia(mk.dataset.make); if (m) makeAd(m, mk); return; }
    const rm = e.target.closest('[data-drop]'); if (rm) { const m = findMedia(rm.dataset.drop); if (m && m.plan && m.plan.length > 1) { m.plan.splice(Number(rm.dataset.i), 1); save(); drawThread(true); } return; }
    const ag = e.target.closest('[data-again]'); if (ag) { const m = findMedia(ag.dataset.again); if (m && m.ask && m.mode === 'ad') { mode = 'ad'; picked = true; drawModes(); $('#adShape').value = m.ask.shape; $('#adLen').value = String(m.ask.length); $('#adVoice').value = m.ask.voice === 'upload' ? 'woman' : m.ask.voice; send(m.ask.prompt); return; } if (m && m.ask) { mode = m.mode; picked = true; shape = m.ask.shape || 'auto'; secs = m.ask.seconds || 5; if ($('#shape')) $('#shape').value = shape; if ($('#secs')) $('#secs').value = String(secs); drawModes(); send(m.ask.prompt); } return; }
    const b = e.target.closest('[data-copy]'); if (b) { navigator.clipboard.writeText(b.closest('.code').querySelector('code').textContent).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); }); } const i = e.target.closest('[data-idea]'); if (i) send(i.dataset.idea); });
  $('#model').onchange = () => { localStorage.setItem('tai.model', $('#model').value); };
  const planEdit = e => { const f = e.target.closest('[data-f]'); if (!f) return; const m = findMedia(f.dataset.k); if (m && m.plan && m.plan[f.dataset.i]) { m.plan[f.dataset.i][f.dataset.f] = f.value; save(); if (f.tagName === 'SELECT') { f.blur(); drawThread(true); } } };
  $('#thread').addEventListener('input', planEdit); $('#thread').addEventListener('change', planEdit);
  drawStatus(); drawChats(); drawThread();
}
function drawStatus() {
  const on = ST.online && ST.ready !== false && ST.models.length;
  $('#stat').innerHTML = '<i class="dot' + (on ? '' : ' off') + '"></i>' + (on ? 'Ready' : !ST.online ? 'The AI computer is not connected' : ST.ready === false ? 'The AI program is not running' : 'No AI model is installed yet')
  if (saveErr) $('#stat').innerHTML += '<br><span class="savewarn">' + esc(saveErr) + '</span>';
  const want = localStorage.getItem('tai.model'), sel = $('#model');
  sel.innerHTML = ST.models.map(m => '<option value="' + esc(m.name) + '"' + (m.name === want ? ' selected' : '') + '>' + esc(m.name === 'deepseek-v4-flash' ? 'DeepSeek V4 Flash' : m.name.replace(/:latest$/, '')) + '</option>').join('') || '<option value="">No model</option>';
  sel.hidden = ST.models.length < 2;
}
function drawChats() {
  $('#chats').innerHTML = chats.map(c => '<button type="button" data-id="' + c.id + '" class="' + (cur && c.id === cur.id ? 'on' : '') + '"><span>' + esc(title(c).slice(0, 60)) + '</span><i data-del="' + c.id + '" title="Delete this chat" aria-label="Delete this chat">✕</i></button>').join('');
  $('#chats').querySelectorAll('button').forEach(b => { b.onclick = e => { const d = e.target.closest('[data-del]'); if (d) { if (confirm('Delete this chat from your account? It is gone on every device.')) { const id = d.dataset.del; api('POST', 'chats/delete', { id }).then(() => { chats = chats.filter(c => c.id !== id); delete saved[id]; if (cur && cur.id === id) cur = null; drawChats(); drawThread(); }).catch(err => alert(err.message)); } return; } if (busy) return; $('#sh').classList.remove('open'); const c = chats.find(x => x.id === b.dataset.id); if (c) openChat(c); }; });
}
function srcThumb(src) {
  if (!src) return '';
  const url = src.local || (src.job ? fileUrl(src.job, src.from ? '' : 'source') : '');
  if (!url) return '<div class="src"><span>' + esc(src.name || 'file') + '</span></div>';
  return '<div class="src">' + (src.video ? '<video src="' + esc(url) + '" muted playsinline preload="metadata"></video>' : '<img src="' + esc(url) + '" alt="">') + '<span>' + esc(src.name || '') + '</span></div>';
}
function adBub(m) {
  const id = esc(m.job || m.key), act = [];
  let body = '';
  if (m.state === 'review' && m.plan) {
    const n = m.plan.length, mins = Math.max(2, Math.round(n * 3.5));
    body = '<div class="plan"><p><b>Here is the plan: ' + n + ' scene' + (n > 1 ? 's' : '') + '.</b> Change anything you like, then press Make. Making it takes about ' + mins + ' minutes on the Mac.</p>' +
      m.plan.map((sc, i) => '<div class="scene"><div class="sn">' + (i + 1) + '</div><div class="sf">' +
        '<label>What we see <textarea rows="2" data-k="' + id + '" data-i="' + i + '" data-f="show">' + esc(sc.show) + '</textarea></label>' +
        (m.ask && m.ask.voice !== 'none' ? '<label>What is said <textarea rows="2" data-k="' + id + '" data-i="' + i + '" data-f="say">' + esc(sc.say) + '</textarea></label>' : '') +
        '<label>Words on screen <input data-k="' + id + '" data-i="' + i + '" data-f="caption" value="' + esc(sc.caption) + '" placeholder="None"></label>' +
        (KITINFO && KITINFO.site && (KITINFO.site.photos || []).length ? '<label>Picture <span class="pick"><select data-k="' + id + '" data-i="' + i + '" data-f="photo"><option value="">The AI makes it</option>' + KITINFO.site.photos.map((p, n) => '<option value="' + p.id + '"' + (sc.photo === p.id ? ' selected' : '') + '>My website photo ' + (n + 1) + '</option>').join('') + '</select>' + (sc.photo ? '<img src="/api/tai/brand/file?kind=photo:' + esc(sc.photo) + '" alt="">' : '') + '</span></label>' : '') + '</div>' +
        (n > 1 ? '<button type="button" class="x" data-drop="' + id + '" data-i="' + i + '" aria-label="Remove scene ' + (i + 1) + '">✕</button>' : '') + '</div>').join('') + '</div>';
    act.push('<button type="button" class="btn sun sm" data-make="' + id + '">Make the ad</button>', '<button type="button" class="btn line sm" data-cancel="' + id + '">Cancel</button>');
  } else if (m.state === 'done') {
    body = '<video class="out" controls playsinline preload="metadata" src="' + esc(fileUrl(m.job)) + '"></video>';
    act.push('<a class="btn line sm" href="' + esc(fileUrl(m.job, '', true)) + '" download>Download</a>');
  } else if (m.state === 'failed' || m.state === 'cancelled' || m.error) {
    body = '<p class="err">' + esc(m.state === 'cancelled' ? 'Cancelled.' : (m.error || 'It stopped with a problem.')) + '</p>';
    if (m.ask) act.push('<button type="button" class="btn line sm" data-again="' + id + '">Try again</button>');
  } else {
    const planning = m.phase !== 'make';
    const t = m.state === 'uploading' ? 'Sending your recording to the Mac… ' + (m.pct || 0) + '%' : m.state === 'waiting' ? (m.ahead ? 'Waiting for ' + m.ahead + ' job' + (m.ahead > 1 ? 's' : '') + ' ahead of it' : 'Starting…') : planning ? 'Planning the scenes…' : (m.note || 'Making your ad') + '…';
    const el = m.started ? Date.now() - m.started : 0;
    body = '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + esc(t) + '</b>' + (m.state === 'working' && el ? '<span class="tm">' + mmss(el) + (!planning && m.plan ? ' · usually about ' + Math.max(2, Math.round(m.plan.length * 3.5)) + ' min' : '') + '</span>' : '') + '</div>' +
      (m.state === 'working' && !planning ? '<div class="bar"><i style="width:' + (m.progress || 1) + '%"></i></div>' : '') +
      '<p class="hint">' + (planning ? 'The AI is splitting your script into scenes. You check them before anything is made.' : 'You can close this page. The ad keeps being made on the Mac and shows up here when you come back.') + '</p>';
    if (m.job && (m.state === 'waiting' || m.state === 'working')) act.push('<button type="button" class="btn line sm" data-cancel="' + id + '">Cancel</button>');
  }
  const meta = m.state === 'done' && m.took ? 'Ad' + (m.seconds ? ' · ' + Math.round(m.seconds) + ' s long' : '') + ' · made on the Mac in ' + mmss(m.took) : '';
  return '<div class="msg ai"><div class="bub media">' + body + (act.length ? '<div class="acts">' + act.join('') + '</div>' : '') + '</div>' + (meta ? '<div class="meta">' + esc(meta) + '</div>' : '') + '</div>';
}
function mediaBub(m) {
  if (m.mode === 'ad') return adBub(m);
  if (m.mode === 'code') return codeBub(m);
  const k = m.mode === 'video' ? 'video' : 'picture', id = esc(m.job || m.key), act = [];
  let body = '';
  if (m.state === 'done') {
    body = m.mode === 'video' ? '<video class="out" controls playsinline preload="metadata" src="' + esc(fileUrl(m.job)) + '"></video>' : '<a href="' + esc(fileUrl(m.job)) + '" target="_blank" rel="noopener"><img class="out" src="' + esc(fileUrl(m.job)) + '" alt="' + esc(m.prompt || '') + '"></a>';
    act.push('<a class="btn line sm" href="' + esc(fileUrl(m.job, '', true)) + '" download>Download</a>', '<button type="button" class="btn line sm" data-change="' + id + '">Change this</button>');
  } else if (m.state === 'failed' || m.state === 'cancelled' || m.error) {
    body = '<p class="err">' + esc(m.state === 'cancelled' ? 'Cancelled.' : (m.error || 'It stopped with a problem.')) + '</p>';
    if (m.ask) act.push('<button type="button" class="btn line sm" data-again="' + id + '">Try again</button>');
  } else {
    const t = m.state === 'uploading' ? 'Sending your file to the Mac… ' + (m.pct || 0) + '%' : m.state === 'waiting' ? (m.ahead ? 'Waiting for ' + m.ahead + ' job' + (m.ahead > 1 ? 's' : '') + ' ahead of it' : 'Starting…') : /^Making part/.test(m.note || '') ? m.note + '…' : 'Making your ' + k + '…';
    const el = m.started ? Date.now() - m.started : 0, eta = (m.eta || 0) * 1000;
    const pct = m.progress > 0 ? m.progress : eta ? Math.min(95, Math.round(el / eta * 100)) : 0;
    body = '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + esc(t) + '</b>' + (m.state === 'working' && el ? '<span class="tm">' + mmss(el) + (eta ? ' · usually about ' + mmss(eta) : '') + '</span>' : '') + '</div>' + (m.state === 'working' ? '<div class="bar"><i style="width:' + pct + '%"></i></div>' : '') + '<p class="hint">' + (m.mode === 'video' ? 'You can close this page. The video keeps being made on the Mac and shows up here when you come back.' : 'This takes about half a minute.') + '</p>';
    if (m.job && (m.state === 'waiting' || m.state === 'working')) act.push('<button type="button" class="btn line sm" data-cancel="' + id + '">Cancel</button>');
  }
  const meta = m.state === 'done' && m.took ? (m.mode === 'video' ? 'Video' : 'Picture') + ' · made on the Mac in ' + mmss(m.took) : '';
  return '<div class="msg ai"><div class="bub media">' + body + (act.length ? '<div class="acts">' + act.join('') + '</div>' : '') + '</div>' + (meta ? '<div class="meta">' + esc(meta) + '</div>' : '') + '</div>';
}
function bubble(m) {
  if (m.media && m.role === 'assistant') return mediaBub(m.media);
  if (m.role === 'user') return '<div class="msg user">' + (m.src ? srcThumb(m.src) : '') + '<div class="bub">' + (m.ask ? '<span class="tag">' + ({ video: 'Video', ad: 'Ad', code: 'Code' }[m.ask] || 'Picture') + '</span>' : '') + esc(m.content) + '</div></div>';
  return '<div class="msg ai"><div class="bub">' + (m.content ? md(m.content) : '') + (m.wait ? '<span class="wait"><i></i><i></i><i></i>' + (m.thinking ? ' Thinking' : '') + '</span>' : '') + (m.error ? '<p class="err">' + esc(m.error) + '</p>' : '') + '</div>' + (m.meta ? '<div class="meta">' + esc(m.meta) + '</div>' : '') + '</div>';
}
function drawThread(keep) {
  const col = $('#col'), th = $('#thread'), atEnd = th.scrollHeight - th.scrollTop - th.clientHeight < 80;
  $('#ttl').textContent = cur ? title(cur).slice(0, 80) : 'New chat';
  const off = !ST.online ? '<div class="banner"><b>The AI computer is not connected right now.</b> ' + (ST.admin ? 'Check that the Mac is on and that Trivedi Home is running.' : 'Try again in a little while.') + '</div>' : ST.ready === false ? '<div class="banner"><b>The AI program is not running on the Mac.</b></div>' : !ST.models.length ? '<div class="banner"><b>No AI model is installed on the Mac yet.</b></div>' : '';
  if (!cur || !cur.msgs.length) { col.dataset.key = ''; col._parts = null; col.innerHTML = off + `<div class="empty"><span class="mark" style="width:54px;height:54px;border-radius:16px;margin:0 auto">${STAR}</span><h2>What can I help with?</h2><p>${mediaOn() ? 'Ask a question, or ask for a picture or a video. Add a picture or video to change it.' : 'Ask a question, paste something to fix, or try one of these.'}</p>
      <div class="ideas">${(mediaOn() ? [['Make a picture', 'Make a picture of a cozy hotel lobby at night with warm lamps and a welcome sign.'], ['Make a video', 'Make a video of rain falling on a hotel parking lot at dusk, the camera slowly moving toward the lit entrance.']] : []).concat([['Write a message', 'Write a friendly reminder to staff about clocking in on time.'], ['Explain something', 'Explain what a night audit does in a hotel, in simple words.'], ['Fix my writing', 'Fix the grammar and make this sound professional: '], ['Help with code', 'Write a JavaScript function that adds up a list of prices in cents and returns dollars.']]).map(([a, b]) => '<button type="button" data-idea="' + esc(b) + '"><b>' + a + '</b>' + esc(b) + '</button>').join('')}</div></div>`; return; }
  // Only messages that changed are redrawn, so a video that is playing keeps playing while another one is being made.
  const parts = cur.msgs.map(bubble), key = cur.id + '|' + off;
  if (col.dataset.key !== key || !col._parts || col._parts.length > parts.length) { col.dataset.key = key; col.innerHTML = off + parts.map(h => '<div class="mw">' + h + '</div>').join(''); col._parts = parts; }
  else {
    const ws = col.querySelectorAll(':scope > .mw');
    parts.forEach((h, i) => { if (col._parts[i] === h) return; if (ws[i] && ws[i].contains(document.activeElement) && document.activeElement.matches('textarea,input')) { parts[i] = col._parts[i]; return; } if (ws[i]) ws[i].innerHTML = h; else col.insertAdjacentHTML('beforeend', '<div class="mw">' + h + '</div>'); });
    col._parts = parts;
  }
  if (atEnd || !keep) th.scrollTop = th.scrollHeight;
}
function newChat() { if (busy) return; cur = null; drawChats(); drawThread(); $('#q').focus(); }
function setBusy(b) { busy = b; const s = $('#send'); s.textContent = b ? 'Stop' : 'Send'; s.className = 'btn ' + (b ? 'line' : 'dark'); }

async function send(text) {
  text = String(text || '').trim();
  if (codeOn() && mode === 'code') return sendCode(text);
  if (mediaOn() && mode === 'ad') return sendAd(text);
  if (mediaOn() && (mode === 'image' || mode === 'video')) return sendMedia(text);
  if (!text || busy) return;
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [] }; chats.unshift(cur); }
  cur.msgs.push({ role: 'user', content: text }); const a = { role: 'assistant', content: '', wait: true }; cur.msgs.push(a);
  $('#q').value = ''; $('#q').style.height = 'auto'; setBusy({}); drawChats(); drawThread();
  const t0 = Date.now();
  try {
    const r = await api('POST', 'ask', { model: $('#model').value, messages: cur.msgs.slice(0, -1).filter(m => !m.media && !m.ask && m.content).map(m => ({ role: m.role, content: m.content })) });
    busy.id = r.id; let from = 0, miss = 0;
    for (;;) {
      await new Promise(res => setTimeout(res, 450));
      let p; try { p = await api('GET', 'part?id=' + r.id + '&from=' + from); miss = 0; } catch (e) { if (e.status === 404 || ++miss > 6) throw e; continue; }
      if (p.text) { a.content += p.text; from = p.next; }
      a.thinking = p.thinking && !a.content;
      if (p.error) a.error = p.error;
      if (p.done) { a.meta = (r.model || '').replace(/:latest$/, '') + ' · ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s' + (busy.stopped ? ' · stopped' : ''); break; }
      drawThread(true);
    }
  } catch (e) { a.error = e.message; }
  a.wait = false; delete a.thinking; if (!a.content && !a.error) a.error = 'No answer came back. Try again.';
  setBusy(null); save(); drawThread(true); $('#q').focus();
}
/* ----- pictures and video (site owner): made on the Mac by Draw Things; the files stay on the Mac ----- */
const VWORDS = /\b(video|videos|clip|animate|animation|animated|movie|film)\b/i, PWORDS = /\b(picture|pictures|image|images|photo|photos|drawing|logo|poster|illustration|wallpaper|flyer|painting|artwork)\b/i, MAKE = /\b(make|create|generate|draw|design|paint|render|produce|give me|show me|turn)\b/i;
function guess() {
  if (!mediaOn() || picked || mode === 'ad' || mode === 'code') return;
  const t = $('#q').value, was = mode;
  mode = attach ? (VWORDS.test(t) || (attach.video && !PWORDS.test(t)) ? 'video' : 'image') : MAKE.test(t) && VWORDS.test(t) ? 'video' : MAKE.test(t) && PWORDS.test(t) ? 'image' : 'chat';
  if (mode !== was) drawModes();
}
function drawModes() {
  if (!mediaOn()) return;
  document.querySelectorAll('#modes [data-mode]').forEach(b => { const on = b.dataset.mode === mode; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  $('#shapeL').hidden = mode === 'chat' || mode === 'ad' || mode === 'code'; $('#secsL').hidden = mode !== 'video'; $('#adOpts').hidden = mode !== 'ad'; if ($('#codeOpts')) $('#codeOpts').hidden = mode !== 'code'; $('#clip').hidden = mode === 'code';
  if (mode === 'code' && !codeOn()) mode = 'chat';
  if (mode === 'ad' && !adOn()) mode = 'chat';
  const M = ST.media || {}, A = ST.ad || {}, vo = $('#adVoice').value;
  const miss = mode === 'image' && !M.image ? 'The picture maker is not ready on the Mac yet. ' + (M.why || '') : mode === 'video' && !M.video ? 'The video maker is not ready on the Mac yet. ' + (M.why || '') :
    mode === 'ad' && !A.ready ? 'The Ad Maker is not ready on the Mac yet. ' + (A.why || '') : mode === 'ad' && (vo === 'man' || vo === 'woman') && !A.voice ? 'The AI voice is not set up on the Mac yet. Choose "My recording" or "No voice" for now.' : mode === 'ad' && vo === 'upload' && !(attach && attach.audio) ? 'Add your recording with the paperclip.' : mode === 'code' && !ST.code.ready ? 'Code mode is not ready on the Mac yet. ' + (ST.code.why || '') : '';
  $('#q').placeholder = mode === 'image' ? (attach ? 'Say what to change in the picture' : 'Describe the picture to make') : mode === 'video' ? (attach ? 'Say what the video should show' : 'Describe the video to make') : mode === 'ad' ? 'Paste your ad script here' : mode === 'code' ? 'Say what to change, in plain words' : 'Ask TrivediAI anything';
  $('#fine').textContent = miss || (mode === 'video' ? (secs > 10 ? 'Longer than 10 seconds: made in parts of up to 10 s that carry on from each other, about ' + Math.round(secs / 10 * 4) + ' minutes. Chat waits until it is done.' : 'Videos take a few minutes. While one is being made, chat answers wait until it is done.') : mode === 'image' ? 'Pictures take about half a minute. Everything is made on our own Mac.' : mode === 'ad' ? 'You check the scenes before anything is made. Your logo, ending card and music come from the Brand kit.' : mode === 'code' ? 'The AI on the Mac makes the change in its own copy. Nothing goes live until you press Make it live.' : 'TrivediAI can be wrong. Check anything important. Your chats are saved in your account.');
  $('#fine').classList.toggle('warn', !!miss);
}
function setAttach(a) {
  if (attach && attach.local) URL.revokeObjectURL(attach.local);
  if (a && a.file && a.audio) {
    if (!/\.(mp3|m4a|wav|aac|ogg|mp4|mov|webm)$/i.test(a.name)) { alert('Add a sound recording (M4A, MP3, WAV) or a video with your voice.'); return; }
  } else if (a && a.file) {
    if (!PIC.test(a.name) && !VID.test(a.name) && !/^(image|video)\//.test(a.file.type || '')) { alert('Add a picture (JPG, PNG, HEIC, WEBP) or a video (MP4, MOV).'); return; }
    if (a.file.size > 2 * 1024 * 1024 * 1024) { alert('That file is too big. 2 GB at most.'); return; }
    if (!a.audio) a.local = URL.createObjectURL(a.file);
  }
  attach = a; const el = $('#att');
  if (!a) { el.hidden = true; el.innerHTML = ''; } else {
    const t = a.local || a.thumb;
    el.hidden = false; el.innerHTML = a.audio ? '<span class="ic">Voice</span><span class="nm">Your recording: ' + esc(a.name) + '</span><button type="button" data-unattach aria-label="Remove">✕</button>' : (t ? (a.video ? '<video src="' + esc(t) + '" muted playsinline preload="metadata"></video>' : '<img src="' + esc(t) + '" alt="">') : '<span class="ic">' + (a.video ? 'Video' : 'Picture') + '</span>') + '<span class="nm">' + (a.from ? 'Changing ' : '') + esc(a.name) + '</span><button type="button" data-unattach aria-label="Remove">✕</button>';
  }
  if (!picked && a && !a.audio) mode = a.video ? 'video' : 'image';
  drawModes();
}
const findMedia = key => { for (const c of chats) for (const m of c.msgs || []) if (m.media && (m.media.job === key || m.media.key === key)) return m.media; return null; };
async function sendMedia(text) {
  if (!text) { $('#q').focus(); return; }
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [] }; chats.unshift(cur); }
  const a = attach, ask = { prompt: text, shape, seconds: secs };
  const md = { key: 'k' + Date.now().toString(36), mode, state: a && a.file ? 'uploading' : 'waiting', prompt: text, ask };
  cur.msgs.push({ role: 'user', content: text, ask: mode, src: a ? { name: a.name, video: !!a.video, local: a.local || a.thumb || '', from: a.from || '' } : null });
  cur.msgs.push({ role: 'assistant', content: '', media: md });
  attach = null; $('#att').hidden = true; $('#att').innerHTML = ''; $('#q').value = ''; $('#q').style.height = 'auto'; picked = false; mode = 'chat'; drawModes();
  drawChats(); drawThread(); save();
  try {
    const r = await api('POST', 'media', { mode: md.mode, prompt: text, shape, seconds: secs, source: !!(a && a.file), from: a && a.from ? a.from : '' });
    md.job = r.job.id; const um = cur.msgs[cur.msgs.length - 2]; if (um.src) um.src.job = a.from || md.job; save();
    if (a && a.file) {
      for (let off = 0; off < a.file.size;) {
        const piece = a.file.slice(off, off + PIECE), r2 = await fetch('/api/tai/media/upload?job=' + md.job + '&offset=' + off + '&total=' + a.file.size + '&name=' + encodeURIComponent(a.name), { method: 'POST', credentials: 'same-origin', headers: { 'x-ld': '1', 'content-type': 'application/octet-stream' }, body: piece });
        if (!r2.ok) { let d = {}; try { d = await r2.json(); } catch (e) { /* none */ } throw new Error(d.error || 'The upload stopped (' + r2.status + ').'); }
        off += piece.size; md.pct = Math.round(off / a.file.size * 100); drawThread(true);
      }
      await api('POST', 'media/start', { job: md.job });
      md.state = 'waiting';
    }
    applyJob(md, r.job);
  } catch (e) { md.state = 'failed'; md.error = e.message; }
  save(); drawThread(true); watch();
}
function applyJob(md, j, now) {
  if (!j) return;
  const skew = now ? Date.now() - now : 0;
  md.state = j.state === 'new' ? md.state : j.state; md.progress = j.progress || 0; md.eta = j.eta || md.eta; md.ahead = j.ahead || 0;
  if (j.started) md.started = j.started + skew;
  if (j.error) md.error = j.error;
  if (j.state === 'done' && j.started && j.ended) md.took = j.ended - j.started;
  md.note = j.note || md.note;
  if (md.mode === 'code') { for (const k of ['summary', 'changes', 'tests', 'testsOk', 'steps', 'live', 'sha', 'projectName', 'projectNote', 'more']) if (j[k] !== undefined) md[k] = j[k]; if (!j.error) delete md.error; }
  if (md.mode === 'ad') { md.phase = j.phase || md.phase; md.note = j.note || ''; if (j.seconds) md.seconds = j.seconds; if (j.state === 'review' && !md.plan) { md.plan = (j.scenes || []).map(x => ({ ...x })); if (!KITINFO) api('GET', 'brand').then(k => { KITINFO = k; drawThread(true); }).catch(() => {}); } }
}
async function poll(md) {
  try { const r = await api('GET', (md.mode === 'ad' ? 'ad/job' : md.mode === 'code' ? 'code/job' : 'media/job') + '?job=' + encodeURIComponent(md.job)); applyJob(md, r.job, r.now); md.miss = 0; }
  catch (e) { if (e.status === 400 || e.status === 404 || ++md.miss > 40) { md.state = 'failed'; md.error = e.status === 503 ? e.message : e.message || 'Lost track of it.'; } }
  save(); drawThread(true);
}
let watching = null;
function watch() {
  if (watching) return;
  watching = setInterval(async () => {
    const open = [];
    for (const c of chats) for (const m of c.msgs || []) if (m.media && m.media.job && (m.media.state === 'waiting' || m.media.state === 'working' || m.media.live === 'working')) open.push(m.media);
    if (!open.length) { clearInterval(watching); watching = null; return; }
    for (const md of open) await poll(md);
  }, 3000);
}

/* ----- Code mode (site owner): the Mac AI changes one of his projects on its own branch; live only when he says ----- */
function codeBub(m) {
  const id = esc(m.job || m.key), act = [];
  let body = '';
  const steps = (m.steps || []).slice(-5).map(t => '<li>' + esc(t) + '</li>').join('');
  if (m.state === 'review') {
    const tests = m.testsOk === true ? '<span class="ok">Safety tests passed</span>' : m.testsOk === false ? '<span class="bad">Safety tests failed</span>' : '<span class="na">Tests not run here (GitHub runs them before publishing)</span>';
    body = '<div class="code-out"><p class="sum">' + esc(m.summary || 'The change is ready.') + '</p>' + (m.projectNote ? '<p class="hint">' + esc(m.projectNote) + '</p>' : '') +
      '<div class="cfiles"><b>Files changed</b><ul>' + (m.changes || []).slice(0, -1).map(f => '<li><code>' + esc(f.split('|')[0].trim()) + '</code><span>' + esc((f.split('|')[1] || '').trim()) + '</span></li>').join('') + '</ul></div>' +
      '<p class="tests">' + tests + '</p>' + (m.testsOk === false && m.tests ? '<pre class="tlog">' + esc(m.tests) + '</pre>' : '') +
      '<details class="diff"' + (m.diffOpen ? ' open' : '') + '><summary data-cdiff="' + id + '">Show the exact changes</summary><pre>' + (m.diff ? diffHtml(m.diff) : 'Loading…') + '</pre></details>' +
      (m.error ? '<p class="err">' + esc(m.error) + '</p>' : '') +
      '<label class="more">Ask for more changes <textarea rows="2" id="more-' + id + '" placeholder="For example: also make the text bigger"></textarea></label></div>';
    if (m.live === 'working') body += '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + esc(m.note || 'Working') + '…</b></div>';
    else act.push('<button type="button" class="btn sun sm" data-cact="live" data-k="' + id + '"' + (m.testsOk === false ? ' title="The tests failed: GitHub will not publish it"' : '') + '>Make it live</button>',
      '<button type="button" class="btn line sm" data-cact="more" data-k="' + id + '">Send more changes</button>',
      '<button type="button" class="btn line sm" data-cact="discard" data-k="' + id + '">Throw it away</button>');
  } else if (m.state === 'done' && m.live === 'pushed') {
    body = '<p class="sum"><b>Sent to GitHub.</b> ' + esc(m.summary || '') + '</p><p class="hint">GitHub runs the safety tests and puts it live in about 2 minutes. If a test fails, the website stays as it was.</p>';
  } else if (m.state === 'cancelled') {
    body = '<p class="hint">' + esc(m.live === 'discarded' ? 'Thrown away. Nothing was changed on the website.' : 'Cancelled. Nothing was changed on the website.') + '</p>';
  } else if (m.state === 'failed' || m.error && m.state !== 'waiting' && m.state !== 'working') {
    body = '<p class="err">' + esc(m.error || 'It stopped with a problem.') + '</p>' + (steps ? '<ul class="steps">' + steps + '</ul>' : '');
  } else {
    const el = m.started ? Date.now() - m.started : 0;
    const t = m.state === 'waiting' ? (m.ahead ? 'Waiting for ' + m.ahead + ' job' + (m.ahead > 1 ? 's' : '') + ' ahead of it' : 'Starting…') : 'Working on ' + (m.projectName || 'your project') + '…';
    body = '<div class="prog"><span class="wait"><i></i><i></i><i></i></span><b>' + esc(t) + '</b>' + (m.state === 'working' && el ? '<span class="tm">' + mmss(el) + ' · usually 3 to 15 min</span>' : '') + '</div>' +
      (steps ? '<ul class="steps">' + steps + '</ul>' : '') + '<p class="hint">You can close this page. The change waits on the Mac for you to check it.</p>';
    if (m.job) act.push('<button type="button" class="btn line sm" data-cancel="' + id + '">Cancel</button>');
  }
  return '<div class="msg ai"><div class="bub media codebub">' + body + (act.length ? '<div class="acts">' + act.join('') + '</div>' : '') + '</div>' + (m.model ? '<div class="meta">' + esc(m.model.replace(/:latest$/, '')) + ' on the Mac</div>' : '') + '</div>';
}
function diffHtml(d) {
  return esc(d.length > 120000 ? d.slice(0, 120000) + '\n…' : d).split('\n').map(l => /^\+(?!\+\+)/.test(l) ? '<ins>' + l + '</ins>' : /^-(?!--)/.test(l) ? '<del>' + l + '</del>' : /^@@/.test(l) ? '<i>' + l + '</i>' : l).join('\n');
}
async function showDiff(m, el) {
  setTimeout(() => { m.diffOpen = el.closest('details').open; }, 0);
  if (m.diff) return;
  try { const r = await api('GET', 'code/job?diff=1&job=' + encodeURIComponent(m.job)); m.diff = r.job.diff || '(no changes)'; } catch (e) { m.diff = 'Could not load the changes: ' + e.message; }
  m.diffOpen = true; drawThread(true);
}
async function codeAct(m, act, btn) {
  let more = '';
  if (act === 'more') { const t = $('#more-' + (m.job || m.key)); more = t ? t.value.trim() : ''; if (more.length < 4) { if (t) t.focus(); return; } }
  if (act === 'discard' && !confirm('Throw this change away? Nothing on the website changes.')) return;
  if (act === 'live' && !confirm(m.testsOk === false ? 'The safety tests failed, so GitHub will not publish it. Send it anyway?' : 'Put this change live on trivedipos.com?')) return;
  btn.disabled = true;
  try {
    const r = await api('POST', 'code/act', { job: m.job, act, ask: more });
    if (act === 'more') { cur.msgs.splice(cur.msgs.findIndex(x => x.media === m), 0, { role: 'user', content: more, ask: 'code' }); m.diff = ''; m.diffOpen = false; }
    applyJob(m, r.job);
  } catch (e) { alert(e.message); }
  save(); drawThread(true); watch();
}
async function sendCode(text) {
  const proj = $('#codeProj').value;
  if (!proj) { $('#codeProj').focus(); $('#fine').textContent = 'Pick which project to change first.'; $('#fine').classList.add('warn'); return; }
  if (text.length < 8) { $('#q').focus(); return; }
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [] }; chats.unshift(cur); }
  const md = { key: 'k' + Date.now().toString(36), mode: 'code', state: 'waiting', ask: { prompt: text, project: proj } };
  cur.msgs.push({ role: 'user', content: text, ask: 'code' }); cur.msgs.push({ role: 'assistant', content: '', media: md });
  $('#q').value = ''; $('#q').style.height = 'auto';
  drawChats(); drawThread(); save();
  try { const r = await api('POST', 'code', { ask: text, project: proj }); md.job = r.job.id; md.model = r.job.model; applyJob(md, r.job); }
  catch (e) { md.state = 'failed'; md.error = e.message; }
  save(); drawThread(true); watch();
}

/* ----- Ad Maker (site owner): plan -> check -> make, on the Mac ----- */
async function upload(url, file, onPct) {
  for (let off = 0; off < file.size;) {
    const piece = file.slice(off, off + PIECE), r = await fetch(url + '&offset=' + off + '&total=' + file.size + '&name=' + encodeURIComponent(file.name), { method: 'POST', credentials: 'same-origin', headers: { 'x-ld': '1', 'content-type': 'application/octet-stream' }, body: piece });
    if (!r.ok) { let d = {}; try { d = await r.json(); } catch (e) { /* none */ } throw new Error(d.error || 'The upload stopped (' + r.status + ').'); }
    off += piece.size; if (onPct) onPct(Math.round(off / file.size * 100));
  }
}
async function sendAd(text) {
  if (text.length < 10) { $('#q').focus(); return; }
  const voice = $('#adVoice').value, a = attach;
  if (voice === 'upload' && !(a && a.audio && a.file)) { drawModes(); $('#clip').focus(); return; }
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [] }; chats.unshift(cur); }
  const ask = { prompt: text, shape: $('#adShape').value, length: Number($('#adLen').value), voice };
  const md = { key: 'k' + Date.now().toString(36), mode: 'ad', phase: 'plan', state: voice === 'upload' ? 'uploading' : 'waiting', ask };
  cur.msgs.push({ role: 'user', content: text, ask: 'ad' }); cur.msgs.push({ role: 'assistant', content: '', media: md });
  attach = null; $('#att').hidden = true; $('#att').innerHTML = ''; $('#q').value = ''; $('#q').style.height = 'auto';
  drawChats(); drawThread(); save();
  try {
    const r = await api('POST', 'ad', { script: text, shape: ask.shape, length: ask.length, voice });
    md.job = r.job.id; save();
    if (voice === 'upload') { await upload('/api/tai/ad/upload?job=' + md.job, a.file, p => { md.pct = p; drawThread(true); }); await api('POST', 'ad/start', { job: md.job }); md.state = 'waiting'; }
    applyJob(md, r.job);
  } catch (e) { md.state = 'failed'; md.error = e.message; }
  save(); drawThread(true); watch();
}
async function makeAd(md, btn) {
  btn.disabled = true;
  try { const r = await api('POST', 'ad/go', { job: md.job, scenes: md.plan }); md.plan = r.job.scenes; md.state = 'waiting'; md.phase = 'make'; applyJob(md, r.job); }
  catch (e) { alert(e.message); btn.disabled = false; return; }
  save(); drawThread(true); watch();
}
/* brand kit dialog: logo, ending card, music; saved on the Mac */
const KIT = [['logo', 'Logo', 'In the top corner of every scene. A PNG with a see-through background looks best.', 'image/*'], ['end', 'Ending card', 'Shown at the end (4 seconds), like your route list, address and phone. A picture or a short video.', 'image/*,video/*'], ['music', 'Music', 'Plays quietly under the voice. Use music you have the right to use.', 'audio/*,.mp3,.m4a,.wav']];
async function openKit() {
  const d = $('#kit'); $('#kitRows').innerHTML = '<p class="hint">Loading…</p>'; if (!d.open) d.showModal();
  try { drawKit(await api('GET', 'brand')); } catch (e) { $('#kitRows').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}
let KITINFO = null, sitePoll = null;
function drawSite(si) {
  const el = $('#siteOut'); if (!el) return; si = si || {};
  if (si.url && !$('#siteUrl').value) $('#siteUrl').value = si.url;
  if (si.state === 'working') { el.innerHTML = '<p class="hint"><span class="wait"><i></i><i></i><i></i></span> Reading your website… this takes up to a minute.</p>'; return; }
  const facts = [['Name', si.name], ['Phone', si.phone], ['E-mail', si.email], ['Address', si.address]].filter(x => x[1]);
  el.innerHTML = (si.error ? '<p class="err">' + esc(si.error) + '</p>' : '') + (si.url && si.state !== 'failed' ? '<div class="sfacts">' + (facts.length ? facts.map(([k, v]) => '<span><b>' + k + '</b> ' + esc(v) + '</span>').join('') : '<span>No name or phone was found on the page.</span>') +
    '<span><b>Photos</b> ' + (si.photos || []).length + ' found' + ((si.photos || []).length ? ' (pick them for a scene in the plan)' : '') + '</span></div>' +
    ((si.photos || []).length ? '<div class="sphotos">' + si.photos.slice(0, 12).map(p => '<img src="/api/tai/brand/file?kind=photo:' + p.id + '" alt="" loading="lazy">').join('') + '</div>' : '') +
    '<button type="button" class="btn line sm" data-sitedel>Forget website</button>' : '');
}
async function getSite() {
  const u = $('#siteUrl').value.trim(); if (!u) { $('#siteUrl').focus(); return; }
  try { drawKit(await api('POST', 'brand/site', { url: u })); } catch (e) { $('#siteOut').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; return; }
  clearInterval(sitePoll); sitePoll = setInterval(async () => { try { const k = await api('GET', 'brand'); if (!k.site || k.site.state !== 'working') { clearInterval(sitePoll); sitePoll = null; } drawKit(k); } catch (e) { clearInterval(sitePoll); } }, 2500);
}
function drawKit(info) {
  KITINFO = info; drawSite(info.site);
  const t = Date.now();
  $('#kitRows').innerHTML = KIT.map(([k, name, help, acc]) => { const f = info[k];
    const prev = !f ? '<span class="ic">None</span>' : k === 'music' ? '<audio controls preload="none" src="/api/tai/brand/file?kind=music&t=' + t + '"></audio>' : /^video\//.test(f.type) ? '<video src="/api/tai/brand/file?kind=' + k + '&t=' + t + '" muted playsinline preload="metadata"></video>' : '<img src="/api/tai/brand/file?kind=' + k + '&t=' + t + '" alt="">';
    if (k === 'end' && !f && info.site && (info.site.name || info.site.phone)) help = 'None uploaded: one is made from your website (logo, name, address, phone).';
    return '<div class="krow"><div class="kprev">' + prev + '</div><div class="kt"><b>' + name + '</b><span>' + (f ? esc(f.name) : help) + '</span><i id="kp-' + k + '"></i></div><label class="btn line sm">' + (f ? 'Replace' : 'Upload') + '<input type="file" data-kit="' + k + '" accept="' + acc + '" hidden></label>' + (f ? '<button type="button" class="btn line sm" data-kdel="' + k + '">Remove</button>' : '') + '</div>'; }).join('');
}
async function kitPick(e) {
  const inp = e.target.closest('[data-kit]'); if (!inp || !inp.files[0]) return; const k = inp.dataset.kit, f = inp.files[0];
  try { await upload('/api/tai/brand/upload?kind=' + k, f, p => { const el = $('#kp-' + k); if (el) el.textContent = 'Uploading… ' + p + '%'; }); drawKit(await api('GET', 'brand')); }
  catch (err) { const el = $('#kp-' + k); if (el) el.textContent = err.message; }
}
async function kitClick(e) { const b = e.target.closest('[data-kdel]'); if (!b) return; if (!confirm('Remove this from the brand kit?')) return; try { drawKit(await api('POST', 'brand/delete', { kind: b.dataset.kdel })); } catch (err) { alert(err.message); } }

function stop() { if (busy && busy.id && !busy.stopped) { busy.stopped = true; api('POST', 'stop', { id: busy.id }).catch(() => {}); } }

async function boot() {
  try { ST = await api('GET', 'status'); } catch (e) { if (e.status === 401) { location.replace('/signin?next=' + encodeURIComponent('/ai/')); return; } app.innerHTML = '<p class="boot">' + esc(e.message) + '</p>'; return; }
  if (!ST.can) return noAccess();
  KEY = 'tai.chats.' + (ST.name || ''); await load(); shell(); if (mediaOn()) watch();
  setInterval(async () => { if (busy) return; try { const s = await api('GET', 'status'); if (s.can) { const ch = s.online !== ST.online || s.models.length !== ST.models.length || s.ready !== ST.ready || JSON.stringify(s.media) !== JSON.stringify(ST.media) || JSON.stringify(s.ad) !== JSON.stringify(ST.ad); ST = s; if (ch) drawModes(); if (ch) { drawStatus(); drawThread(true); } } } catch (e) { /* next time */ } }, 30000);
}
boot();
})();
