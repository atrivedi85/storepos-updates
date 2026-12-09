// Hotel Desk: "Guest Messages" (Manage menu). Messages from booking-site guests that come in through Channex, and the replies staff send from here.
// Left: the list of conversations. Right: the conversation with a reply box. Loaded after app.js, so it shares S, op, run, esc, toast, $, stamp.
// Every button uses data-gm="..." so the main screen's click handler never sees it. Housekeeping never sees any of this (the server refuses it too).
'use strict';
const GM = { list: null, open: 0, cur: null, busy: false };
const gmOn = () => !!(S && S.gm && S.gm.on);
const gmBadge = () => gmOn() && S.gm.unread ? ` <span class="badge r">${S.gm.unread}</span>` : '';
const gmLink = r => { const x = gmOn() && r && r.id && S.gm.byRes && S.gm.byRes[r.id]; return x ? `<a href="#" data-gm="res" data-id="${x.thread}">Messages (${x.n})</a>` : ''; };
function vGmsg() { setTimeout(gmLoad, 0); return `<h1>Guest Messages</h1><div id="gmBox"><p class="hint">Loading...</p></div>`; }
async function gmLoad() {
  const box = $('#gmBox'); if (!box) return;
  await run(async () => {
    const r = await op('gmList', {}); GM.list = r; if (r.counts) S.gm = r.counts;
    if (GM.open) { const o = await op('gmOpen', { id: GM.open }); GM.cur = o; if (o.counts) S.gm = o.counts; }
    const b = $('#gmBox'); if (b) b.innerHTML = gmBody(); const sc = $('#gmMsgs'); if (sc) sc.scrollTop = sc.scrollHeight;
  });
}
const gmWhen = t => t ? stamp(t) : '';
function gmBody() {
  const L = GM.list; if (!L || !L.on) return '<div class="card"><p>Guest messages are not turned on for this hotel.</p><p class="hint">Your provider manages this. Ask them to turn on Guest Messages.</p></div>';
  const rows = L.threads.map(t => `<a href="#" class="gmrow ${GM.open === t.id ? 'on' : ''}" data-gm="pick" data-id="${t.id}"><b>${esc(t.guest)}</b> ${t.unread ? `<span class="badge r">${t.unread}</span>` : ''}<div class="hint">${esc(t.provider)} · ${esc(t.arrive || '')}${t.depart ? ' to ' + esc(t.depart) : ''}</div><div class="hint">${esc((t.last || '').slice(0, 70))}</div></a>`).join('') || '<p class="hint">No messages yet.</p>';
  const c = GM.cur && GM.cur.thread && GM.cur.thread.id === GM.open ? GM.cur : null;
  const right = !c ? '<p class="hint">Pick a conversation on the left.</p>' : `<div class="gmhead"><b>${esc(c.thread.guest)}</b> <span class="hint">${esc(c.thread.provider)}${c.thread.conf ? ' · reservation ' + esc(c.thread.conf) : ''}${c.thread.room ? ' · room ' + esc(c.thread.room) : ''}</span>${c.thread.res ? ` <a href="#" data-act="openRes" data-id="${c.thread.res}">Open reservation</a>` : ''}</div>
    <div class="gmmsgs" id="gmMsgs">${c.msgs.map(m => `<div class="gmm ${m.dir === 'out' ? 'out' : 'in'}"><div>${esc(m.text).replace(/\n/g, '<br>')}</div>${(m.att || []).filter(u => /^https:/.test(u)).map(u => `<div><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">Attachment</a></div>`).join('')}<div class="hint">${gmWhen(m.at)}${m.dir === 'out' ? ' · ' + (m.state === 'sent' ? 'sent' : m.state === 'error' ? '<b class="err">not sent: ' + esc(m.error || 'error') + '</b> <a href="#" data-gm="retry" data-id="' + m.id + '">Send again</a>' : 'sending...') : ''}</div></div>`).join('') || '<p class="hint">No messages.</p>'}</div>
    <textarea id="gmText" rows="3" placeholder="Write a reply"></textarea><div class="hint">Do not send card numbers or ID pictures here.</div><div class="err" id="gmErr"></div><div class="bar"><button class="btn blue" data-gm="send">Send reply</button>${typeof aiOn === 'function' && aiOn() && c.msgs.length && c.msgs[c.msgs.length - 1].dir === 'in' ? ' <button class="btn" data-gm="suggest" id="gmSug">Suggest reply (AI)</button>' : ''}</div>`;
  return `<div class="gmwrap"><div class="gmlist card">${rows}</div><div class="gmconv card">${right}</div></div>`;
}
async function gmSend(msgId) {
  if (GM.busy) return; const id = GM.open, ta = $('#gmText'), text = ta ? ta.value.trim() : ''; if (!msgId && !text) return;
  GM.busy = true; try {
    await run(async () => {
      if (!msgId) { const c = GM.cur; c.msgs.push({ id: 0, dir: 'out', text, at: Date.now(), state: 'sending', att: [] }); $('#gmBox').innerHTML = gmBody(); }
      let r; try { r = await op('gmReply', msgId ? { id, msgId } : { id, text }); } catch (e) { const er = $('#gmErr'); if (er) er.textContent = e.message; await gmLoad(); const er2 = $('#gmErr'); if (er2) er2.textContent = e.message; return; }
      if (r.counts) S.gm = r.counts;
      if (r.gm && r.gm.state === 'error') toast('The reply was not sent.'); else toast('Sent.'); await gmLoad();
    });
  } finally { GM.busy = false; }
}
// Suggest reply (owner, Dec 9): the owner's AI PC writes a draft from the conversation and the hotel's own facts. It only fills the box; the desk reads, changes and sends it.
async function gmSuggest() {
  const id = GM.open, b = $('#gmSug'), er = $('#gmErr'); if (!id || GM.sug) return; GM.sug = true; if (b) { b.disabled = true; b.textContent = 'Writing…'; } if (er) er.textContent = '';
  try {
    const r = await api('/gm/suggest', { id });
    const ta = $('#gmText'); if (GM.open !== id || !ta) return;
    if (!r.ok) { if (er) er.textContent = r.error || 'The AI could not write a reply.'; return; }
    if (ta.value.trim() && !confirm('Replace what you typed with the AI\'s draft?')) return;
    ta.value = r.suggestion; ta.focus(); toast('Draft written. Read it and change it before you send it.');
  } catch (e) { if (er) er.textContent = e.message; } finally { GM.sug = false; const b2 = $('#gmSug'); if (b2) { b2.disabled = false; b2.textContent = 'Suggest reply (AI)'; } }
}
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-gm]'); if (!el) return; e.preventDefault(); const a = el.dataset.gm, d = el.dataset;
  if (a === 'open') { GM.open = 0; GM.cur = null; view.name = 'gmsg'; return render(); }
  if (a === 'res') { GM.open = +d.id; GM.cur = null; $('#modal').innerHTML = ''; view.name = 'gmsg'; return render(); }
  if (a === 'pick') { GM.open = +d.id; GM.cur = null; return gmLoad(); }
  if (a === 'send') return gmSend(0);
  if (a === 'suggest') return gmSuggest();
  if (a === 'retry') return gmSend(+d.id);
});
