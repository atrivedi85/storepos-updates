/* TrivediAI chat page (trivedipos.com/ai). Server: cloud/src/ai.js (/api/tai/*). Conversations are kept only in this browser. */
(() => {
'use strict';
const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"/></svg>';
const CK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
let ST = null, chats = [], cur = null, busy = null, KEY = 'tai.chats';

async function api(method, path, body) {
  const r = await fetch('/api/tai/' + path, { method, credentials: 'same-origin', headers: { 'x-ld': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let d = {}; try { d = await r.json(); } catch (e) { /* none */ }
  if (!r.ok) throw Object.assign(new Error(d.error || 'Error ' + r.status), { status: r.status }); return d;
}
const load = () => { try { chats = JSON.parse(localStorage.getItem(KEY) || '[]'); if (!Array.isArray(chats)) chats = []; } catch (e) { chats = []; } };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(chats.slice(0, 60))); } catch (e) { /* storage full or off: the chat still works until the page closes */ } };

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

/* ----- the page about TrivediAI (signed out, or not turned on) ----- */
function intro(state) {
  const next = encodeURIComponent('/ai/');
  app.innerHTML = `<div class="intro"><div class="itop"><a class="sp" href="/"><span class="mark">${STAR}</span>TrivediAI</a><a href="/">Trivedi POS home</a></div>
    <div class="ibody"><div>
      <h1>Your own AI assistant, on our own computer.</h1>
      <p class="lead">TrivediAI answers questions, writes and explains, and helps with code. It runs on a computer Trivedi POS owns, so what you type is not sent to another AI company.</p>
      ${state === 'off' ? '<p class="note"><b>TrivediAI is not turned on for your login yet.</b><br>Ask the owner to tick TrivediAI for you in People and logins. Then open this page again.</p>' : `<a class="btn sun" href="/books/login?next=${next}">Sign in to use TrivediAI</a> &nbsp; <a class="btn line" style="background:transparent;color:#fff;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.4)" href="/books/login?signup=1">Create an account</a>`}
      <ul class="ipts"><li>${CK}<span>Comes with your Trivedi account, once the owner turns it on for you</span></li><li>${CK}<span>Your chats are kept in your own browser, not on the website</span></li><li>${CK}<span>Good at everyday writing, questions and code</span></li></ul>
    </div>
    <div class="demo" aria-hidden="true"><div class="q">Write a polite note to a guest who left a charger in room 204.</div><div class="a">Here is a short note you can send:<br><br>"Hello, this is the front desk. We found a phone charger in room 204 after your stay. We are holding it for you. Would you like to pick it up, or should we mail it to you?"</div><div class="q">Make it shorter.</div><div class="a">"Hi, we found your charger in room 204 and are holding it at the front desk. Pick up or mail?"</div></div>
    </div></div>`;
}

/* ----- the chat ----- */
const title = c => (c.msgs.find(m => m.role === 'user') || {}).content || 'New chat';
function shell() {
  app.innerHTML = `<div class="shell" id="sh"><aside class="side"><div class="brand"><span class="mark">${STAR}</span>TrivediAI</div>
      <button class="btn sun new" id="new">New chat</button><div class="chats" id="chats"></div>
      <div class="sfoot"><span id="stat"></span><span>${esc(ST.name || '')} · <a href="/account">My account</a> · <a href="/">Home</a></span></div></aside>
    <section class="main"><div class="top"><button class="btn line menu" id="menu" aria-label="Chats">Chats</button><h1 id="ttl"></h1><select id="model" aria-label="AI model"></select></div>
      <div class="thread" id="thread"><div class="col" id="col"></div></div>
      <div class="compose"><form class="box" id="form"><textarea id="q" rows="1" placeholder="Ask TrivediAI anything" aria-label="Your question"></textarea><button class="btn dark" id="send" type="submit">Send</button></form>
      <p class="fine">TrivediAI can be wrong. Check anything important. Your chats stay in this browser.</p></div></section></div>`;
  $('#new').onclick = () => { newChat(); $('#sh').classList.remove('open'); };
  $('#menu').onclick = () => $('#sh').classList.toggle('open');
  $('#form').onsubmit = e => { e.preventDefault(); busy ? stop() : send($('#q').value); };
  const q = $('#q'); q.oninput = () => { q.style.height = 'auto'; q.style.height = Math.min(220, q.scrollHeight) + 'px'; };
  q.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#form').requestSubmit(); } };
  $('#thread').addEventListener('click', e => { const b = e.target.closest('[data-copy]'); if (b) { navigator.clipboard.writeText(b.closest('.code').querySelector('code').textContent).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); }); } const i = e.target.closest('[data-idea]'); if (i) send(i.dataset.idea); });
  $('#model').onchange = () => { localStorage.setItem('tai.model', $('#model').value); };
  drawStatus(); drawChats(); drawThread();
}
function drawStatus() {
  const on = ST.online && ST.ready !== false && ST.models.length;
  $('#stat').innerHTML = '<i class="dot' + (on ? '' : ' off') + '"></i>' + (on ? 'Ready' : !ST.online ? 'The AI computer is not connected' : ST.ready === false ? 'The AI program is not running' : 'No AI model is installed yet');
  const want = localStorage.getItem('tai.model'), sel = $('#model');
  sel.innerHTML = ST.models.map(m => '<option value="' + esc(m.name) + '"' + (m.name === want ? ' selected' : '') + '>' + esc(m.name.replace(/:latest$/, '')) + '</option>').join('') || '<option value="">No model</option>';
  sel.hidden = ST.models.length < 2;
}
function drawChats() {
  $('#chats').innerHTML = chats.map(c => '<button type="button" data-id="' + c.id + '" class="' + (cur && c.id === cur.id ? 'on' : '') + '"><span>' + esc(title(c).slice(0, 60)) + '</span><i data-del="' + c.id + '" title="Delete this chat" aria-label="Delete this chat">✕</i></button>').join('');
  $('#chats').querySelectorAll('button').forEach(b => { b.onclick = e => { const d = e.target.closest('[data-del]'); if (d) { if (confirm('Delete this chat from this browser?')) { chats = chats.filter(c => c.id !== d.dataset.del); save(); if (cur && cur.id === d.dataset.del) cur = null; drawChats(); drawThread(); } return; } if (busy) return; cur = chats.find(c => c.id === b.dataset.id); $('#sh').classList.remove('open'); drawChats(); drawThread(); }; });
}
function bubble(m) {
  if (m.role === 'user') return '<div class="msg user"><div class="bub">' + esc(m.content) + '</div></div>';
  return '<div class="msg ai"><div class="bub">' + (m.content ? md(m.content) : '') + (m.wait ? '<span class="wait"><i></i><i></i><i></i>' + (m.thinking ? ' Thinking' : '') + '</span>' : '') + (m.error ? '<p class="err">' + esc(m.error) + '</p>' : '') + '</div>' + (m.meta ? '<div class="meta">' + esc(m.meta) + '</div>' : '') + '</div>';
}
function drawThread(keep) {
  const col = $('#col'), th = $('#thread'), atEnd = th.scrollHeight - th.scrollTop - th.clientHeight < 80;
  $('#ttl').textContent = cur ? title(cur).slice(0, 80) : 'New chat';
  const off = !ST.online ? '<div class="banner"><b>The AI computer is not connected right now.</b> ' + (ST.admin ? 'Check that the Mac is on and that Trivedi Home is running.' : 'Try again in a little while.') + '</div>' : ST.ready === false ? '<div class="banner"><b>The AI program is not running on the Mac.</b></div>' : !ST.models.length ? '<div class="banner"><b>No AI model is installed on the Mac yet.</b></div>' : '';
  if (!cur || !cur.msgs.length) { col.innerHTML = off + `<div class="empty"><span class="mark" style="width:54px;height:54px;border-radius:16px;margin:0 auto">${STAR}</span><h2>What can I help with?</h2><p>Ask a question, paste something to fix, or try one of these.</p>
      <div class="ideas">${[['Write a message', 'Write a friendly reminder to staff about clocking in on time.'], ['Explain something', 'Explain what a night audit does in a hotel, in simple words.'], ['Fix my writing', 'Fix the grammar and make this sound professional: '], ['Help with code', 'Write a JavaScript function that adds up a list of prices in cents and returns dollars.']].map(([a, b]) => '<button type="button" data-idea="' + esc(b) + '"><b>' + a + '</b>' + esc(b) + '</button>').join('')}</div></div>`; return; }
  col.innerHTML = off + cur.msgs.map(bubble).join('');
  if (atEnd || !keep) th.scrollTop = th.scrollHeight;
}
function newChat() { if (busy) return; cur = null; drawChats(); drawThread(); $('#q').focus(); }
function setBusy(b) { busy = b; const s = $('#send'); s.textContent = b ? 'Stop' : 'Send'; s.className = 'btn ' + (b ? 'line' : 'dark'); }

async function send(text) {
  text = String(text || '').trim(); if (!text || busy) return;
  if (!cur) { cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), msgs: [] }; chats.unshift(cur); }
  cur.msgs.push({ role: 'user', content: text }); const a = { role: 'assistant', content: '', wait: true }; cur.msgs.push(a);
  $('#q').value = ''; $('#q').style.height = 'auto'; setBusy({}); drawChats(); drawThread();
  const t0 = Date.now();
  try {
    const r = await api('POST', 'ask', { model: $('#model').value, messages: cur.msgs.slice(0, -1).map(m => ({ role: m.role, content: m.content })) });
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
function stop() { if (busy && busy.id && !busy.stopped) { busy.stopped = true; api('POST', 'stop', { id: busy.id }).catch(() => {}); } }

async function boot() {
  try { ST = await api('GET', 'status'); } catch (e) { if (e.status === 401) return intro('out'); app.innerHTML = '<p class="boot">' + esc(e.message) + '</p>'; return; }
  if (!ST.can) return intro('off');
  KEY = 'tai.chats.' + (ST.name || ''); load(); shell();
  setInterval(async () => { if (busy) return; try { const s = await api('GET', 'status'); if (s.can) { const ch = s.online !== ST.online || s.models.length !== ST.models.length || s.ready !== ST.ready; ST = s; if (ch) { drawStatus(); drawThread(true); } } } catch (e) { /* next time */ } }, 30000);
}
boot();
})();
