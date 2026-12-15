// Hotel Desk: Guest photos (owner, Dec 9 2026). Server side: cloud/src/hotel-gphoto.js. Styles: gphoto.css.
// 1. Staff Chat: "Attach to guest" under every photo (and in the big photo) -> a picker (guess from "104 is smoking") -> the picture is copied onto the guest's stay.
// 2. Reservation window and Guest Folio: a "Photos" tab (thumbnails, big view, Add photo, Delete for owner / manager).
// 3. A yellow notice when the guest has pictures from earlier stays (reservation, folio, New Reservation / Walk-In).
// Buttons here use data-gp="..." (the main click handler of app.js and the chat's handler never see them).
'use strict';
const GP = { pick: null, d: null, fo: null, add: { kind: 'Smoking' } };
const GP_KINDS = ['Smoking', 'Damage', 'Pet', 'Other'];
const gpHk = () => !!(S && S.me && ['hk', 'hks'].includes(S.me.role));
const gpDesk = () => !!(S && S.me) && !gpHk();
const gpMonDay = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const gpRange = (a, b) => { if (!a || !b) return ''; const x = gpMonDay(a), y = gpMonDay(b); return x.split(' ')[0] === y.split(' ')[0] ? x + '–' + y.split(' ')[1] : x + ' – ' + y; };
const gpDay = at => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const gpWho = c => (c.room ? 'Room ' + esc(c.room) : 'No room yet') + (c.last ? ' · ' + esc(c.last) + (c.first ? ', ' + esc(c.first) : '') : '') + (c.arrive ? ' · ' + gpRange(c.arrive, c.depart) : '');

/* ---------- Staff Chat ---------- */
// Under a chat photo: the tag (if it is attached) and the small button. Called from chBubble in chat.js.
function gpChatBtn(m) {
  if (!m.pic || m.del || !S || !S.me) return '';
  const att = m.pic.att || [], hk = gpHk();
  const tag = att.length ? `<div class="gptag">📎 ${hk ? 'Attached' : 'Attached to ' + att.map(x => esc((x.room || '') + (x.room && x.last ? ' · ' : '') + (x.last || ''))).join(', ')}</div>` : '';
  if (gpAskShow(m)) return gpAskHtml(m);
  return tag + `<button type="button" class="gpbtn" data-gp="pick" data-id="${m.id}">${att.length ? 'Attach to another guest' : 'Attach to guest'}</button>`;
}
// Owner, Dec 15: a photo that the AI did not pick up ASKS under it: "Save this photo to a guest's folio?" -> type the room -> Save.
// Not asked when the photo is already attached, when a suggestion from the same person (within 5 minutes) is still open (Yes on it attaches the photo),
// after "Not now" on this screen, or for photos older than 3 days.
GP.askVal = {}; GP.askErr = {};
const gpNo = () => { try { return JSON.parse(localStorage.getItem('gpAskNo') || '[]'); } catch (e) { return []; } };
function gpAskShow(m) {
  if (!m.pic || m.del || (m.pic.att || []).length || !(Date.now() - (m.at || 0) < 3 * 864e5) || gpNo().includes(m.id)) return false;
  const near = (typeof CH !== 'undefined' && CH.msgs || []).some(x => x.name === m.name && Math.abs((x.at || 0) - (m.at || 0)) < 5 * 60e3 && x.hint && !x.hint.done);
  return !near;
}
const gpAskHtml = m => `<div class="gpask"><div class="gpaskq">📎 Save this photo to a guest's folio?</div><div class="gpaskrow"><input class="gpaskin" id="gpAsk${m.id}" data-gpask="${m.id}" placeholder="Room #" maxlength="12" autocomplete="off" aria-label="Room number" value="${esc(GP.askVal[m.id] || '')}"><button type="button" class="btn sm blue" data-gp="askSave" data-id="${m.id}">Save</button><button type="button" class="btn sm" data-gp="askNo" data-id="${m.id}">Not now</button></div>${GP.askErr[m.id] ? `<div class="err">${esc(GP.askErr[m.id])}</div>` : ''}</div>`;
async function gpAskSave(id) {
  const m = CH.msgs.find(x => x.id === id), inp = $('#gpAsk' + id), room = String((inp && inp.value) || GP.askVal[id] || '').trim(); if (!m || !m.pic) return;
  const fail = t => { GP.askErr[id] = t; if (typeof chPaintList === 'function') chPaintList(); const i = $('#gpAsk' + id); if (i) i.focus(); };
  if (!room) return fail('Type the room number.');
  const d = await api('/op', { op: 'guestFilePick', a: { msgId: id, q: room } }), exact = (d.choices || []).filter(c => String(c.room).toLowerCase() === room.toLowerCase());
  const here = exact.filter(c => c.status === 'inhouse'), pickFrom = here.length ? here : exact;
  if (!pickFrom.length) return fail('Nobody is in room ' + room + ' today. Check the number, or use "Attach to guest" to search by name.');
  if (pickFrom.length > 1) { GP.askErr[id] = ''; await gpPickOpen(id); const q = $('#gpQ'); if (q) { q.value = room; gpSearch(); } return; }   // more than one guest for that room: the full picker
  const g = await api('/op', { op: 'guestFilePick', a: { msgId: id } }), c = pickFrom[0];
  const r = await api('/op', { op: 'guestFileAdd', a: { msgId: id, res: c.res, kind: g.kind || 'Other', note: g.note || '' } });
  m.pic.att = r.tags; delete GP.askVal[id]; delete GP.askErr[id]; if (typeof chPaintList === 'function') chPaintList();
  toast(gpHk() ? 'Saved to room ' + c.room + '.' : 'Saved to room ' + c.room + (c.last ? ' · ' + c.last : '') + '.');
}
function gpAskNo(id) { const l = gpNo(); l.push(id); try { localStorage.setItem('gpAskNo', JSON.stringify(l.slice(-300))); } catch (e) { /* private window: it asks again next time */ } if (typeof chPaintList === 'function') chPaintList(); }
const gpViewBtn = id => `<button type="button" class="chhb gpvb" data-gp="pick" data-id="${id}" aria-label="Attach to guest" title="Attach to guest">📎</button>`;
async function gpPickOpen(id) {
  const m = CH.msgs.find(x => x.id === id); if (!m || !m.pic) return;
  const d = await api('/op', { op: 'guestFilePick', a: { msgId: id } });
  GP.pick = { msg: id, thumb: m.pic.thumb, res: d.pre || 0, kind: d.kind || 'Other', note: d.note || '', choices: d.choices, att: d.attached || [], guess: !!d.pre, ask: false, q: '' };
  gpPickDraw();
}
function gpChoiceRows() {
  const p = GP.pick, list = p.choices.slice().sort((a, b) => (b.res === p.res) - (a.res === p.res));
  if (!list.length) return `<div class="gpnone">${p.q ? 'Nobody matches “' + esc(p.q) + '”.' : 'Nobody is in the hotel right now.'}</div>`;
  return list.map(c => `<button type="button" class="gpchoice${c.res === p.res ? ' on' : ''}" data-gp="choose" data-res="${c.res}"><span class="gpwho">${gpWho(c)}</span><span class="gpwhen">${esc(c.when)}</span></button>`).join('');
}
function gpPickDraw() {
  const p = GP.pick, over = $('#chOver'); if (!p || !over) return;
  const old = p.att.length ? p.att.map(x => esc(x.room ? 'Room ' + x.room + (x.last ? ' · ' + x.last : '') : 'a guest')).join(', ') : '';
  over.innerHTML = `<div class="chsheetback gpback" data-gp="x"><div class="gpsheet" role="dialog" aria-label="Attach to a guest">
    <div class="gphead"><b>Attach this photo to a guest</b><button type="button" class="gpx" data-gp="x" aria-label="Close">✕</button></div>
    <div class="gpbody"><div class="gptop"><img src="${p.thumb}" alt="The photo"><div class="hint">${gpHk() ? 'Pick the room. The desk can then see the photo on that guest.' : 'The picture is copied onto the guest\'s stay, so it is still there when the guest comes back, even after the chat is cleaned up.'}</div></div>
    ${p.guess ? '<div class="gpguess">We think this is the guest below, from the words around the photo. Change it if it is wrong.</div>' : ''}
    <input id="gpQ" class="gpq" placeholder="${gpHk() ? 'Room number' : 'Room number or guest name'}" value="${esc(p.q)}" autocomplete="off" aria-label="Search">
    <div class="gplist" id="gpList">${gpChoiceRows()}</div>
    <div class="gplab">What is it about?</div><div class="gpkinds">${GP_KINDS.map(k => `<button type="button" class="gpkind${p.kind === k ? ' on' : ''}" data-gp="kind" data-k="${k}">${k}</button>`).join('')}</div>
    <label class="gplab" for="gpNote">Note (optional)</label><input id="gpNote" class="gpq" maxlength="300" value="${esc(p.note)}" placeholder="For example: burn marks on the nightstand">
    ${p.ask ? `<div class="gpwarn">This photo is already attached to ${old}. Attach it to this guest as well?</div>` : ''}
    <div class="err" id="gpErr" role="alert"></div></div>
    <div class="gpfoot"><button type="button" class="btn" data-gp="x">Cancel</button><button type="button" class="btn blue" data-gp="save" ${p.res ? '' : 'disabled'}>${p.ask ? 'Yes, attach it too' : 'Attach photo'}</button></div></div></div>`;
}
let gpQT = 0;
function gpSearch() {
  const p = GP.pick; if (!p) return; const q = ($('#gpQ') || {}).value || ''; clearTimeout(gpQT);
  gpQT = setTimeout(async () => { try { const d = await api('/op', { op: 'guestFilePick', a: { msgId: p.msg, q } }); if (GP.pick !== p) return; p.q = q; p.choices = d.choices; const l = $('#gpList'); if (l) l.innerHTML = gpChoiceRows(); } catch (e) { /* the next key press tries again */ } }, 220);
}
async function gpPickSave() {
  const p = GP.pick; if (!p || !p.res) return; p.note = ($('#gpNote') || {}).value || ''; const err = $('#gpErr'); if (err) err.textContent = '';
  if (p.att.length && !p.ask) { p.ask = true; return gpPickDraw(); }
  try {
    const d = await api('/op', { op: 'guestFileAdd', a: { msgId: p.msg, res: p.res, kind: p.kind, note: p.note, again: p.att.length > 0 } });
    const m = CH.msgs.find(x => x.id === p.msg); if (m && m.pic) m.pic.att = d.tags; const c = p.choices.find(x => x.res === p.res);
    GP.pick = null; $('#chOver').innerHTML = ''; if (typeof chPaintList === 'function') chPaintList(); GP.fo = null; toast(gpHk() ? 'Attached.' : 'Attached to ' + (c && c.room ? 'room ' + c.room : 'the guest') + (c && c.last ? ' · ' + c.last : '') + '.');
  } catch (e) { if (err) err.textContent = e.message; else toast(e.message, true); }
}

/* ---------- the notice and the Photos tab ---------- */
const gpNoticeHtml = n => n ? `<b>${n.n} photo${n.n === 1 ? '' : 's'} on file from earlier stay${n.n === 1 ? '' : 's'}:</b> ${n.kinds.map(k => esc(k.kind) + ' (' + gpDay(k.at) + ')').join(', ')}${n.more ? ', and ' + n.more + ' more' : ''} <a href="#" data-gp="earlier">View</a>` : '';
const gpHtmlCard = (f, big) => `<figure class="gpfig"><button type="button" class="gpth" data-gp="view" data-id="${f.id}" aria-label="Open the ${esc(f.kind)} photo"><img src="${f.thumb}" alt="${esc(f.kind)} photo" loading="lazy"></button><figcaption><b class="gpk gpk-${esc(f.kind)}">${esc(f.kind)}</b>${f.note ? ' ' + esc(f.note) : ''}<span class="hint">${big ? 'Stay ' + esc(f.conf) + (f.room ? ', room ' + esc(f.room) : '') + ', ' + gpRange(f.arrive, f.depart) + '<br>' : ''}${esc(f.by)} · ${gpDay(f.at)}</span></figcaption></figure>`;
function gpBoxHtml(d, resId) {
  const a = GP.add; const files = d.files || [];
  return `<div class="gpbox"><div class="gpbar"><h3>Photos (${files.length})</h3><button type="button" class="btn blue sm" data-gp="addOpen">Add photo</button></div>
    ${d.notice ? `<div class="infoban gpban">${gpNoticeHtml(d.notice)}</div>` : ''}
    <div class="gpadd" id="gpAdd" hidden><div class="gpkinds">${GP_KINDS.map(k => `<button type="button" class="gpkind${a.kind === k ? ' on' : ''}" data-gp="addKind" data-k="${k}">${k}</button>`).join('')}</div>
      <input id="gpAddNote" class="gpq" maxlength="300" placeholder="Note (optional)"><div class="gprow"><input type="file" id="gpFile" accept="image/*"><button type="button" class="btn blue" data-gp="addSave" data-res="${resId}">Save photo</button><button type="button" class="btn" data-gp="addX">Cancel</button></div><div class="err" id="gpAddErr" role="alert"></div></div>
    ${files.length ? `<div class="gpgrid">${files.map(f => gpHtmlCard(f)).join('')}</div>` : '<p class="hint">No photos on this stay. Attach one from Staff Chat (under any photo: “Attach to guest”) or press Add photo.</p>'}
    <p class="hint small">Pictures of the room, damage or a pet, kept with this guest so they are handy if the guest comes back. Not for ID cards. Only the front desk, night auditor, manager and owner can see them.</p></div>`;
}
// The reservation window (ED) or the guest folio (FO) asks for its numbers here. key: what was asked, so the same question is not asked twice.
async function gpFetch() {
  if (!ED || !gpDesk()) return; const r = ED.r, q = typeof histQuery === 'function' ? histQuery() : '', key = (r.id || 0) + '|' + q + '|' + (ED.gpDirty || 0);
  if (ED.gpKey === key) return gpPaint(); ED.gpKey = key;
  const a = r.id ? { res: r.id, full: false } : { full: false }; if (!r.id) { if (!q) { ED.gp = null; return gpPaint(); } const u = new URLSearchParams(q); Object.assign(a, { last: u.get('last'), first: u.get('first'), phone: u.get('phone'), gid: u.get('guestId') }); }
  try { const d = await api('/op', { op: 'guestFileList', a }); if (ED && ED.gpKey === key) { ED.gp = d; gpPaint(); } } catch (e) { if (ED && ED.gpKey === key) { ED.gp = null; gpPaint(); } }
}
function gpPaint() {
  if (!ED || !gpDesk()) return; const d = ED.gp, b = $('#gpBan'); GP.d = d;
  if (b) { b.hidden = !(d && d.notice); b.innerHTML = d && d.notice ? gpNoticeHtml(d.notice) : ''; }
  const c = $('#gpCnt'); if (c) c.textContent = d && ED.r.id ? ' (' + (d.files || []).length + ')' : '';
  const box = $('#gpBox'); if (box && ED.r.id) box.innerHTML = d ? gpBoxHtml(d, ED.r.id) : '<p class="hint">Loading…</p>';
}
const gpTabBtn = r => gpDesk() && r.id ? `<button type="button" role="tab" class="${ED && ED.tab === 'photos' ? 'on' : ''}" data-act="resTab" data-tab="photos">Photos<span id="gpCnt"></span></button>` : '';
const gpBanHtml = () => gpDesk() ? '<div class="infoban gpban" id="gpBan" hidden></div>' : '';
// Guest Folio
async function gpFolioHook() {
  if (!FO || !gpDesk()) return; const id = FO.res.id;
  if (GP.fo && GP.fo.id === id && GP.fo.d) return gpFolioPaint();
  try { const d = await api('/op', { op: 'guestFileList', a: { res: id, full: false } }); GP.fo = { id, d }; if (FO && FO.res.id === id) gpFolioPaint(); } catch (e) { /* the folio works without it */ }
}
function gpFolioPaint() {
  if (!FO || !GP.fo || GP.fo.id !== FO.res.id) return; const d = GP.fo.d; GP.d = d;
  const b = $('#gpFolBan'); if (b) { b.hidden = !d.notice; b.innerHTML = gpNoticeHtml(d.notice); }
  const c = $('#gpFolCnt'); if (c) c.textContent = ' (' + d.files.length + ')'; const box = $('#gpBox'); if (box) box.innerHTML = gpBoxHtml(d, FO.res.id);
}
const gpFolTab = () => gpDesk() ? `<button class="${FO.tab === 'photos' ? 'on' : ''}" data-act="folTab" data-t="photos">Photos<span id="gpFolCnt">${GP.fo && GP.fo.id === FO.res.id ? ' (' + GP.fo.d.files.length + ')' : ''}</span></button>` : '';
const gpFolBan = () => gpDesk() ? `<div class="infoban gpban" id="gpFolBan" ${GP.fo && GP.fo.id === FO.res.id && GP.fo.d.notice ? '' : 'hidden'}>${GP.fo && GP.fo.id === FO.res.id ? gpNoticeHtml(GP.fo.d.notice) : ''}</div>` : '';
const gpFolBody = () => '<div id="gpBox"><p class="hint">Loading…</p></div>';
async function gpReload() { if (FO && document.querySelector('#gpFolBan')) { GP.fo = null; await gpFolioHook(); } if (ED) { ED.gpDirty = (ED.gpDirty || 0) + 1; ED.gpKey = ''; await gpFetch(); } }

/* ---------- big picture, earlier stays, add, delete ---------- */
async function gpView(id, readOnly) {
  const d = await api('/op', { op: 'guestFileGet', a: { id } }), f = d.file, old = $('#gpView'); if (old) old.remove();
  document.body.insertAdjacentHTML('beforeend', `<div class="gpview" id="gpView" data-gp="viewX" role="dialog" aria-label="Guest photo"><div class="gpvbox"><div class="gpvhead"><div><b class="gpk gpk-${esc(f.kind)}">${esc(f.kind)}</b> ${esc(f.note || '')}<span class="hint">Stay ${esc(f.conf)}${f.room ? ', room ' + esc(f.room) : ''}, ${gpRange(f.arrive, f.depart)} · added by ${esc(f.by)}, ${gpDay(f.at)}${f.small ? ' · only the small picture is in this copy' : ''}</span></div>
    <span>${!readOnly && GP.d && GP.d.canDelete ? `<button type="button" class="btn sm danger" data-gp="del" data-id="${f.id}">Delete</button>` : ''}<button type="button" class="btn sm" data-gp="viewX">Close</button></span></div><div class="gpvimg"><img src="${f.dataUrl}" alt="${esc(f.kind)} photo"></div></div></div>`);
}
async function gpEarlier() {
  let a = { full: true };
  if (FO && $('#gpFolBan')) a.res = FO.res.id;
  else if (ED && ED.r.id) a.res = ED.r.id;
  else { const u = new URLSearchParams(typeof histQuery === 'function' && ED ? histQuery() : ''); Object.assign(a, { last: u.get('last'), first: u.get('first'), phone: u.get('phone'), gid: u.get('guestId'), except: u.get('except') }); }
  const list = (await api('/op', { op: 'guestFileList', a })).earlier;
  const old = $('#gpEarlier'); if (old) old.remove(); GP.earlier = list;
  document.body.insertAdjacentHTML('beforeend', `<div class="gpview" id="gpEarlier" data-gp="earlierX" role="dialog" aria-label="Photos from earlier stays"><div class="gpvbox"><div class="gpvhead"><div><b>Photos from earlier stays</b><span class="hint">Read only. Each one says which stay it came from.</span></div><button type="button" class="btn sm" data-gp="earlierX">Close</button></div>
    <div class="gpgrid big">${list.map(f => gpHtmlCard(f, true)).join('')}</div></div></div>`);
}
async function gpAddSave(res) {
  const file = ($('#gpFile') || {}).files && $('#gpFile').files[0], err = $('#gpAddErr'); if (err) err.textContent = ''; if (!file) { if (err) err.textContent = 'Choose a picture first.'; return; }
  const im = await chLoadImg(file); let full = null;
  for (const [max, q] of [[2400, .92], [2400, .86], [2048, .86], [1800, .84], [1600, .82], [1280, .8]]) { full = chDraw(im, max, q); if (full.url.length < 1650000) break; }
  if (full.url.length >= 1850000) { if (err) err.textContent = 'That photo is too big.'; return; }
  let th = chDraw(im, 520, .8); if (th.url.length > 110000) th = chDraw(im, 400, .7);
  await api('/op', { op: 'guestFileAdd', a: { res, kind: GP.add.kind, note: ($('#gpAddNote') || {}).value || '', photo: full.url, thumb: th.url } });
  toast('Photo saved.'); await gpReload();
}
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-gp]'); if (!el) return; const a = el.dataset.gp, id = +el.dataset.id || 0;
  if (a === 'x' || a === 'viewX' || a === 'earlierX') { if ((el.classList.contains('gpback') || el.classList.contains('gpview')) && e.target !== el) return; e.preventDefault(); e.stopPropagation(); if (a === 'x') { GP.pick = null; const o = $('#chOver'); if (o) o.innerHTML = ''; } else { const v = $(a === 'viewX' ? '#gpView' : '#gpEarlier'); if (v) v.remove(); } return; }
  e.preventDefault(); e.stopPropagation();
  if (a === 'pick') { const o = $('#chOver'); if (o) o.innerHTML = ''; return run(() => gpPickOpen(id)); }
  if (a === 'choose') { const p = GP.pick; if (!p) return; p.res = +el.dataset.res; p.guess = false; p.ask = false; p.note = ($('#gpNote') || {}).value || p.note; const q = $('#gpQ'); if (q) p.q = q.value; return gpPickDraw(); }
  if (a === 'kind') { const p = GP.pick; if (!p) return; p.kind = el.dataset.k; document.querySelectorAll('.gpkinds .gpkind').forEach(b => b.classList.toggle('on', b.dataset.k === p.kind)); return; }
  if (a === 'save') return run(gpPickSave);
  if (a === 'askSave') return run(() => gpAskSave(id));
  if (a === 'askNo') return gpAskNo(id);
  if (a === 'earlier') return run(gpEarlier);
  if (a === 'view') return run(() => gpView(id, !!el.closest('#gpEarlier')));
  if (a === 'del') return run(async () => { const v0 = $('#gpView'); if (v0) v0.remove(); const ok = await askBox('Delete this photo?', '<p>It is removed for good from this guest and written in the history.</p>', 'Delete photo'); if (!ok) return; await api('/op', { op: 'guestFileDelete', a: { id } }); const v = $('#gpView'); if (v) v.remove(); toast('Photo deleted.'); await gpReload(); });
  if (a === 'addOpen') { const f = $('#gpAdd'); if (f) { f.hidden = !f.hidden; } return; }
  if (a === 'addX') { const f = $('#gpAdd'); if (f) f.hidden = true; return; }
  if (a === 'addKind') { GP.add.kind = el.dataset.k; document.querySelectorAll('#gpAdd .gpkind').forEach(b => b.classList.toggle('on', b.dataset.k === GP.add.kind)); return; }
  if (a === 'addSave') return run(() => gpAddSave(+el.dataset.res));
}, true);
document.addEventListener('input', e => { if (e.target.id === 'gpQ') gpSearch(); if (e.target.dataset && e.target.dataset.gpask) GP.askVal[e.target.dataset.gpask] = e.target.value; });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.gpask) { e.preventDefault(); e.stopPropagation(); run(() => gpAskSave(+e.target.dataset.gpask)); } }, true);
