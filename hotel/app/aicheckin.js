// Hotel Desk: AI Check-in (desk side). Loaded after app.js, so it shares its helpers: S, api, op, run, esc, money, toast, $, refresh, openRes, openNew, dshort, boss.
// The desk takes a photo of the ID (the phone's camera, or a file on a computer), says what the guest wants, and the website asks the owner's AI PC to read it.
// What comes back is a CARD for a person to check: nothing is saved until they press "Check in now" or "Save for the desk".
// Every button here uses data-aa="..." (not data-act), so the main click handler never sees it. The server side is cloud/src/hotel-ai.js.
'use strict';
const AIX = { img: '', text: '', read: null, f: null, plan: null, busy: false, timer: 0, seq: 0 };
const aiOn = () => !!S && !!S.me && (S.me.master || ['owner', 'manager', 'desk', 'night'].includes(S.me.role));
const aiBox = () => $('#aiBox');
const aiClose = () => { const b = aiBox(); if (b) b.remove(); clearTimeout(AIX.timer); AIX.busy = false; };

/* ---------- what the rest of the screens show ---------- */
function aiHomeBar() {   // the "Ready at desk" line above the Home tiles; the two AI buttons are tiles now (aiHomeTiles, Dec 14 2026)
  if (!aiOn()) return '';
  const ready = S.res.filter(r => r.aiReady && r.status === 'reserved');
  return ready.length ? `<div class="aibar"><div class="airdy"><b>Ready at desk (AI):</b> ${ready.map(r => `<a href="#" data-act="openRes" data-id="${r.id}">${esc(gname(r))}${r.room ? ' · ' + esc(r.room) : ''}</a>`).join(' ')}</div></div>` : '';
}
// AI Check-in and Ask Hotel Desk as the first two Home tiles (same grid as the other tiles, so they don't take a row of their own).
function aiHomeTiles() {
  if (!aiOn()) return '';
  return `<span class="aibar aiin"><button type="button" class="tile aitile" data-aa="open"><span class="ic">📷</span><span>AI<br>Check-in</span></button>${typeof asOn === 'function' && asOn() ? '<button type="button" class="tile aitile" data-as="open" id="asHomeBtn"><span class="ic">💬</span><span>Ask<br>Hotel Desk</span></button>' : ''}</span>`;
}
const aiResActs = r => r && r.id && r.aiId && aiOn() ? '<a href="#" data-aa="idView" data-id="' + r.id + '">ID on file</a>' : '';
const aiHistLink = h => h && h.idRes && aiOn() ? ` <span class="idprep">ID on file${h.idOn ? ' from ' + esc(dshort(h.idOn)) : ''} — <a href="#" data-aa="idView" data-id="${h.idRes}">View</a></span>` : '';
const hkSeeOn = () => !!S && !!S.me && ['hk', 'hks'].includes(S.me.role) && !!(((S.config || {}).rules || {}).privacy || {}).hkSeeId;
const hkIdBtn = (no, cls) => { if (!hkSeeOn()) return ''; const g = inRoom(no); return g && g.aiId ? `<button type="button" class="btn sm ${cls || ''}" data-aa="idView" data-id="${g.id}" data-name="${esc(gname(g))}">Guest ID</button>` : ''; };
const idBadge = r => r && r.aiId && aiOn() ? ' <span class="badge s idb" title="An ID photo is on file for this stay">ID</span>' : '';

/* ---------- the ID photo area on every reservation (reservation window and the new reservation / walk-in wizard) ---------- */
// Saves as the same kind of file AI Check-in uses (server op idPhotoSave), so viewing, the log, clean-up and backup follow the same rules.
// A NEW reservation holds the picture in ED.idPending until the reservation is saved, then sends it.
const idpBox = r => {
  if (!aiOn() || !r || (r.id && ['cancelled', 'noshow'].includes(r.status))) return '';
  const pend = !r.id && ED && ED.idPending, has = !!(r.id && r.aiId), canDel = !!(S.me.master || ['owner', 'manager'].includes(S.me.role));
  const pick = (t, first) => `${wcBtn('idp', 'sm')}<label class="btn sm idpbtn" ${wcOk() ? 'hidden' : ''}>${t}<input id="idpFile" type="file" accept="image/*" capture="environment" hidden></label><label class="aigal">or choose a picture<input id="idpFile2" type="file" accept="image/*" hidden></label>`;
  const body = has ? `<p class="hint idpok">An ID photo is on file for this stay.</p><div class="idprow"><button type="button" class="btn sm blue" data-aa="idView" data-id="${r.id}">View ID photo</button>${pick('Replace')}${canDel ? `<button type="button" class="btn sm red" data-aa="idpRemove" data-id="${r.id}">Remove</button>` : ''}</div>`
    : pend ? `<img class="aithumb" src="${ED.idPending}" alt="The ID photo you took"><p class="hint idpok">It is saved when you save the reservation.</p><div class="idprow">${pick('Replace')}<button type="button" class="btn sm" data-aa="idpDrop">Remove</button></div>`
    : `<div class="idprow">${pick('Take / add ID photo')}</div>`;
  return `<div class="idpbox" id="idpBox"><div class="idpt"><b>ID photo</b></div>${body}<div class="err" id="idpErr" role="alert"></div><p class="hint">Only the front desk, night auditor, manager and owner can see it. Every look is written down on the reservation.</p></div>`;
};
const idpPaint = () => { const b = $('#idpBox'); if (b && ED) b.outerHTML = idpBox(ED.r); };
async function idpPick(file) {
  if (!file || !ED) return; const err = $('#idpErr'); if (err) err.textContent = '';
  let img; try { img = await aiShrink(file); } catch (e) { if (err) err.textContent = e.message; return; }
  const r = ED.r; if (!r.id) { ED.idPending = img; toast('ID photo ready. It is saved with the reservation.'); }
  else { await op('idPhotoSave', { id: r.id, image: img }); r.aiId = true; const row = S.res.find(x => x.id === r.id); if (row) row.aiId = true; toast('ID photo saved.'); }
  idpPaint();
}
async function idpSendPending(id, img) {   // after a new reservation is saved
  try { await op('idPhotoSave', { id, image: img }); return ''; } catch (e) { return ' The ID photo could not be saved (' + e.message + '). Open the reservation and add it again.'; }
}
document.addEventListener('change', e => { const t = e.target; if (t && t.id && /^idpFile2?$/.test(t.id)) { const f = t.files && t.files[0]; t.value = ''; run(() => idpPick(f)); } });

/* ---------- the picture: small enough to send (about 1600 px on the long side, JPEG) ---------- */
async function aiShrink(file) {
  // read the file as a data: address (the page's security rule allows data: pictures, not blob: ones)
  const url = typeof file === 'string' ? file : await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => no(new Error('That picture could not be opened. Take it again or choose another one.')); f.readAsDataURL(file); });
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That picture could not be opened. Take it again or choose another one.')); i.src = url; });
    let side = 1600, q = 0.8;
    for (let k = 0; k < 6; k++) {
      const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height, m = Math.min(1, side / Math.max(w0, h0)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w0 * m)); c.height = Math.max(1, Math.round(h0 * m)); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      const out = c.toDataURL('image/jpeg', q); if (out.length * 0.75 <= 700 * 1024) return out;   // the website accepts up to 800 KB
      q = Math.max(0.5, q - 0.1); side = Math.round(side * 0.85);
    }
    throw new Error('That picture is too big even after shrinking it. Take it again closer to the ID.');
  } finally { /* nothing to release */ }
}


/* ---------- the computer's own camera (Chrome / Edge on a PC or Mac) ---------- */
// The phone and the Android app keep the old way (the camera input). On a computer with a camera this opens a live picture;
// the frame goes through aiShrink() exactly like a file, so AI Check-in and the ID photo box carry on as before.
const WC = { stream: null, shot: '', target: 'ai', seq: 0 };
const wcOk = () => { try { return !appBridge() && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && !!(window.matchMedia && (matchMedia('(any-pointer:fine)').matches || matchMedia('(pointer:fine)').matches)) && !(typeof phOn === 'function' && phOn()); } catch (e) { return false; } };
const wcBtn = (target, cls) => wcOk() ? `<button type="button" class="btn ${cls || ''} wcbtn" data-aa="wcam" data-for="${target}">📷 Take a photo with this computer's camera</button>` : '';
const wcStop = () => { WC.seq++; const s = WC.stream; WC.stream = null; if (s) { try { s.getTracks().forEach(t => t.stop()); } catch (e) { /* already stopped */ } } const v = $('#wcVid'); if (v) { try { v.srcObject = null; } catch (e) { /* nothing */ } } };
const wcClose = () => { wcStop(); const b = $('#wcBox'); if (b) b.remove(); };
const wcErr = m => { const e = $('#wcErr'); if (e) e.textContent = m || ''; };
const wcSaved = () => { try { return localStorage.getItem('hotelWebcam') || ''; } catch (e) { return ''; } };
const wcSave = id => { try { localStorage.setItem('hotelWebcam', id); } catch (e) { /* private window: fine */ } };
function wcMsg(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return 'Chrome blocked the camera. Click the camera icon in the address bar and choose Allow.';
  if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError') return 'No camera was found on this computer. Plug one in, or choose a picture instead.';
  if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return 'The camera is busy. Close any other program or tab that is using it, then try again.';
  return 'The camera could not be started. Choose a picture instead.';
}
function wcOpen(target) {
  if (!wcOk() || $('#wcBox')) return; WC.target = target === 'idp' ? 'idp' : 'ai'; WC.shot = '';
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="wcBox"><div class="mbox aibox wcmbox"><div class="mtitle thin">Computer camera</div><div class="xbody">
    <div class="wcstage"><video id="wcVid" autoplay playsinline muted></video><img id="wcImg" alt="The photo just taken" hidden><div class="wcguide" aria-hidden="true"></div></div>
    <label class="wcpick" id="wcPickRow" hidden>Camera <select id="wcSel" aria-label="Which camera"></select></label>
    <p class="hint">Hold the ID flat inside the dashed card and keep it still, then press Take photo.</p>
    <div class="err" id="wcErr" role="alert"></div>
    <div class="mfoot"><button type="button" class="btn" data-aa="wcCancel">Cancel</button><button type="button" class="btn" data-aa="wcRetake" id="wcRetake" hidden>Retake</button><button type="button" class="btn green" data-aa="wcUse" id="wcUse" hidden>Use this photo</button><button type="button" class="btn blue" data-aa="wcShot" id="wcShot" disabled>Take photo</button></div></div></div></div>`);
  run(() => wcStart());
}
async function wcStart(deviceId) {
  wcStop(); const my = WC.seq; wcErr(''); const shot = $('#wcShot'); if (shot) shot.disabled = true;
  const md = navigator.mediaDevices, want = deviceId !== undefined ? deviceId : wcSaved(); let stream = null, lastErr = null;
  const tries = [];
  if (want) tries.push({ video: { deviceId: { exact: want }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  tries.push({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }, { video: true });
  for (const c of tries) { try { stream = await md.getUserMedia(c); break; } catch (e) { lastErr = e; if (/NotAllowed|Security|PermissionDenied|NotReadable|Abort/.test(e && e.name)) break; } }
  if (my !== WC.seq || !$('#wcBox')) { if (stream) stream.getTracks().forEach(t => t.stop()); return; }   // the window was closed while Chrome was asking
  if (!stream) return wcErr(wcMsg(lastErr));
  WC.stream = stream; const v = $('#wcVid'); v.srcObject = stream; try { await v.play(); } catch (e) { /* autoplay starts it */ }
  try {
    const devs = (await md.enumerateDevices()).filter(d => d.kind === 'videoinput'), sel = $('#wcSel'), cur = (stream.getVideoTracks()[0].getSettings() || {}).deviceId;
    if (my === WC.seq && sel && devs.length > 1) { sel.innerHTML = devs.map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === cur ? 'selected' : ''}>${esc(d.label || 'Camera ' + (i + 1))}</option>`).join(''); $('#wcPickRow').hidden = false; }
  } catch (e) { /* the picker is only a help */ }
  if (my === WC.seq && $('#wcShot')) $('#wcShot').disabled = false;
}
function wcShot() {
  const v = $('#wcVid'); if (!v || !WC.stream) return; if (!v.videoWidth) return wcErr('The camera is still starting. Wait a second and try again.');
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  WC.shot = c.toDataURL('image/jpeg', 0.92); const i = $('#wcImg'); i.src = WC.shot; i.hidden = false; v.hidden = true; $('#wcShot').hidden = true; $('#wcRetake').hidden = false; $('#wcUse').hidden = false; wcErr('');
}
function wcRetake() { WC.shot = ''; const i = $('#wcImg'), v = $('#wcVid'); if (i) { i.hidden = true; i.removeAttribute('src'); } if (v) v.hidden = false; const a = $('#wcShot'); if (a) a.hidden = false; const r = $('#wcRetake'); if (r) r.hidden = true; const u = $('#wcUse'); if (u) u.hidden = true; }
async function wcUse() {
  const img = WC.shot, target = WC.target; if (!img) return; wcClose();
  if (target === 'idp') return idpPick(img);
  if (target === 'cu' && typeof cuPick === 'function') return cuPick(img);
  return aiPick(img);
}
document.addEventListener('change', e => { if (e.target && e.target.id === 'wcSel') { wcSave(e.target.value); run(() => wcStart(e.target.value)); } });
window.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#wcBox')) { e.preventDefault(); e.stopImmediatePropagation(); wcClose(); } }, true);
setInterval(() => { if (WC.stream && !$('#wcBox')) wcStop(); }, 1000);   // never leave the camera light on

/* ---------- step 1: photo + sentence ---------- */
function aiOpen() {
  if (!aiOn()) return; aiClose(); Object.assign(AIX, { img: '', text: '', read: null, f: null, plan: null, busy: false, scan: null });
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="aiBox"><div class="mbox aibox"><div class="mtitle thin">AI Check-in</div><div class="xbody" id="aiBody">${aiStep1()}</div></div></div>`);
}
const aiStep1 = (msg, offline) => `<p class="hint">Take a photo of the guest's ID and say what the guest wants. The AI reads it and fills in a card for you to check. <b>Nothing is saved until you press a button.</b></p>
  <div class="aipick">${wcBtn('ai', 'blue aishot')}<label class="btn blue aishot" ${wcOk() ? 'hidden' : ''}>📷 Take a photo of the ID<input id="aiFile" type="file" accept="image/*" capture="environment" hidden></label><label class="aigal">or choose a picture<input id="aiFile2" type="file" accept="image/*" hidden></label></div>
  <div class="aipick"><button type="button" class="btn aiscanbtn" data-aa="scan">🪪 Scan the barcode on the back of the ID</button></div>
  <div id="aiScanOk">${aiScanLine()}</div>
  <div id="aiPrev">${AIX.img ? `<img class="aithumb" src="${AIX.img}" alt="The ID photo you took">` : ''}</div>
  <label class="aitxt">What does the guest want?<textarea id="aiText" rows="2" maxlength="300" placeholder="For example: King for a week, or king suite 2 weeks 2 adults, or NQQ 3 nights">${esc(AIX.text)}</textarea></label>${typeof micBtn === 'function' && voiceOk() ? `<div class="aimic">${micBtn('aiText')} <span class="hint">Click 🎤 and say it</span></div>` : ''}
  <p class="hint">On a phone, tap the microphone on the keyboard to say it instead of typing.</p>
  <div class="err" id="aiErr" role="alert">${esc(msg || '')}</div>
  <div class="mfoot">${offline ? '<button type="button" class="btn blue" data-aa="usual">Check in the usual way</button>' : ''}<button type="button" class="btn" data-aa="close">Cancel</button><button type="button" class="btn green" data-aa="read" id="aiGo">Read and prepare</button></div>`;
// The ID scanner (owner, Dec 4): the barcode on the back of a US or Canadian ID holds the exact name, address, license number and dates, so it is
// better than reading the photo. A scanner gun types it into a box here; on the Android app the phone's camera reads it. Parsing: parseLicense in app.js.
// A photo is still useful (it is kept as the ID on file); the barcode only fills the guest boxes.
const aiScanLine = () => AIX.scan ? `<div class="ainote aiscanok">✔ ID scanned: <b>${esc([AIX.scan.first, AIX.scan.last].filter(Boolean).join(' '))}</b>. The guest boxes will be filled from the barcode. <a href="#" data-aa="scanClear">Remove</a></div>` : '';
function aiScanGot(g) { AIX.scan = g; const t = $('#aiScanX'); if (t) t.remove(); const o = $('#aiScanOk'); if (o) o.innerHTML = aiScanLine(); const e = $('#aiErr'); if (e) e.textContent = ''; }
function aiScanOpen() {
  if (typeof phApp === 'function' && phApp() && typeof appBridge().scanId !== 'undefined') { PH.scanMode = 'ai'; phCall('scanId'); return; }
  if ($('#aiScanX')) return;
  $('#modal').insertAdjacentHTML('beforeend', `<div class="scanov" id="aiScanX"><div class="scanbox"><div class="scantxt">SCAN THE BARCODE ON THE BACK OF THE ID…</div><div class="scanbar"><i></i></div><div class="err scanerr" id="aiScanErr"></div>
    <textarea id="aiScanTxt" class="scancap" rows="5" autocomplete="off" spellcheck="false" aria-label="Scanned ID text"></textarea>
    <div class="scanlinks"><a href="#" data-aa="scanX">Cancel</a><a href="#" data-aa="scanUse">Use what is in the box</a></div></div></div>`);
  $('#aiScanTxt').focus();
}
function aiScanTry(final) {
  const t = $('#aiScanTxt'); if (!t || !t.value.trim()) return; const g = parseLicense(t.value);
  if (g.last) return aiScanGot(g);
  if (final) { $('#aiScanErr').textContent = 'That did not read as an ID barcode. Scan the large barcode on the back of the card.'; t.value = ''; t.focus(); }
}
document.addEventListener('input', e => { if (e.target && e.target.id === 'aiScanTxt') { clearTimeout(AIX.scanT); AIX.scanT = setTimeout(() => aiScanTry(true), 500); } });
async function aiPick(file) {
  if (!file) return; const err = $('#aiErr'); err.textContent = '';
  try { AIX.img = await aiShrink(file); $('#aiPrev').innerHTML = `<img class="aithumb" src="${AIX.img}" alt="The ID photo you took">`; }
  catch (e) { AIX.img = ''; $('#aiPrev').innerHTML = ''; err.textContent = e.message; }
}
async function aiRead() {
  if (AIX.busy) return; AIX.text = ($('#aiText') || {}).value || ''; const err = $('#aiErr');
  if (!AIX.img && !AIX.text.trim() && !AIX.scan) { err.textContent = 'Take a photo of the ID, scan its barcode, or type what the guest wants.'; return; }
  AIX.busy = true; const go = $('#aiGo'); go.disabled = true; go.textContent = 'Reading… (up to a minute)'; err.textContent = '';
  try {
    // with a scanned barcode the photo is not sent to be read (the barcode is exact); only the sentence goes to the AI, if there is one
    const sc = AIX.scan, j = sc && !AIX.text.trim() ? { ok: true, idRead: false, guest: {}, notes: ['Pick the room type.'], needType: true, plan: null, bdate: B(), types: null } : await api('/ai/read', { image: sc ? undefined : AIX.img || undefined, text: AIX.text.trim() });
    if (!j.ok) { AIX.busy = false; $('#aiBody').innerHTML = aiStep1(j.error, !!j.offline); return; }
    if (sc) { j.guest = { last: sc.last, first: sc.first, addr1: sc.addr1, city: sc.city, state: sc.state, zip: sc.zip, country: sc.state ? 'United States' : '', guestId: sc.guestId, dob: sc.dob }; j.expires = sc.expires || ''; j.idType = sc.idType || ''; j.issuer = sc.state || ''; j.scanned = true; j.idRead = false; j.check = []; j.hints = []; }
    AIX.read = j; const g = j.guest || {};
    AIX.f = { last: g.last || '', first: g.first || '', addr1: g.addr1 || '', city: g.city || '', state: g.state || '', zip: g.zip || '', country: g.country || '', guestId: g.guestId || '', dob: g.dob || '', expires: j.expires || '', phone: '', email: '',
      type: j.plan ? j.plan.type : '', room: j.plan ? j.plan.room : '', nights: j.plan ? j.plan.nights : (j.intent && j.intent.nights) || 1, adults: j.plan ? j.plan.adults : (j.intent && j.intent.adults) || 1, children: j.plan ? j.plan.children : (j.intent && j.intent.children) || 0, rate: '' };
    AIX.f0 = j.idRead ? Object.fromEntries(AI_TRACK.map(k => [k, AIX.f[k]])) : null;   // what the AI filled (kept only in this window, only to count which boxes the person changes: names, never values, are sent)
    AIX.plan = j.plan; AIX.busy = false; $('#aiBody').innerHTML = aiCard(); rgCheck(AIX.f, (ph, em, msg) => { if (!aiBox()) return; const p = $('#ai_phone'); if (p && !p.value && ph) { p.value = ph; AIX.f.phone = ph; } if (em && !AIX.f.email) AIX.f.email = em; $('#aiBody').insertAdjacentHTML('afterbegin', `<div class="ainote aiscanok">${esc(msg)}</div>`); }); setTimeout(() => { if (!aiBox()) return; aiGather(); const bad = aiProblems(); if (bad.length) fixBox(bad); }, 60);
  } catch (e) { AIX.busy = false; $('#aiBody').innerHTML = aiStep1(e.message, false); }
}

// Returning guest (owner, Dec 4): after an ID is read or scanned, look for the same person's earlier stays (same ID number, or last name + birth date)
async function rgCheck(g, fill) {
  if (!g || !(String(g.guestId || '').replace(/\W/g, '').length >= 4 || (g.last && g.dob))) return;
  try { const x = await api('/guest/lookup?gid=' + encodeURIComponent(g.guestId || '') + '&last=' + encodeURIComponent(g.last || '') + '&dob=' + encodeURIComponent(g.dob || '')); if (!x.found) return;
    const l = x.last || {}, msg = 'Returning guest' + (x.vip ? ' (VIP)' : '') + ': ' + (x.stays ? x.stays + (x.stays === 1 ? ' stay before' : ' stays before') + (l.arrive ? ', last ' + dshort(l.arrive) + (l.room ? ' in room ' + l.room : '') + (l.type ? ' (' + l.type + ')' : '') : '') : 'has a reservation') + '.' + (x.phone || x.email ? ' Phone and e-mail filled in from the last stay.' : '');
    fill(x.phone || '', x.email || '', msg, x); } catch (e) { /* not important */ }
}
/* ---------- step 2: the card ---------- */
const AI_TRACK = ['last', 'first', 'addr1', 'city', 'state', 'zip', 'guestId', 'dob', 'expires'];
const aiWeak = k => !!(AIX.read && AIX.read.idRead && (AIX.read.check || []).includes(k));   // this box is often wrong for this state (counted from past corrections): shown yellow
const aiField = (k, label, cls, extra) => `<label class="${cls || ''}${aiWeak(k) ? ' aiweak' : ''}">${label}${aiWeak(k) ? ' <span class="aichk">check this</span>' : ''}<input id="ai_${k}" value="${esc(AIX.f[k])}" ${extra || ''}></label>`;
const aiNorm = v => String(v == null ? '' : v).toLowerCase().replace(/\s+/g, ' ').trim();
// Which AI-filled boxes did the person change? Only the box names and the issuing state go to the website.
function aiCorr() {
  if (!AIX.f0 || !AIX.read || !AIX.read.idRead) return undefined; const filled = AI_TRACK.filter(k => aiNorm(AIX.f0[k]) !== ''), wrong = filled.filter(k => aiNorm(AIX.f[k]) !== aiNorm(AIX.f0[k]));
  return { issuer: AIX.read.issuer || '', idType: AIX.read.idType || '', filled, wrong };
}
function aiCard() {
  const j = AIX.read, f = AIX.f, types = j.types || (S.config.types.filter(t => S.config.rooms.some(r => r.type === t.code)).length ? S.config.types.filter(t => S.config.rooms.some(r => r.type === t.code)) : S.config.types).map(t => ({ code: t.code, name: t.name })), read = j.idRead;
  return `${(j.notes || []).map(x => `<div class="ainote">${esc(x)}</div>`).join('')}
  ${read ? '<div class="aiban">Read by AI — please check each box against the ID.</div>' : j.scanned ? '<div class="aiban aiscanned">Filled from the ID barcode. Check that it is the guest\'s own ID.</div>' : ''}
  ${AIX.img ? `<img class="aithumb" src="${AIX.img}" alt="The ID photo">` : ''}
  <div class="sec">Guest${read ? ' <span class="badge a">read by AI</span>' : ''}</div><div class="grid">${aiField('last', 'Last name *', 'c6', 'maxlength="60"')}${aiField('first', 'First name', 'c6', 'maxlength="60"')}${aiField('addr1', 'Address', 'c8', 'maxlength="100"')}
    ${aiField('city', 'City', 'c6', 'maxlength="60"')}${aiField('state', 'State', 'c3', 'maxlength="30"')}${aiField('zip', 'Postal code', 'c3', 'maxlength="15"')}${aiField('guestId', 'ID / license number', 'c6', 'maxlength="40"')}${aiField('phone', 'Phone', 'c6', 'maxlength="30" inputmode="tel"')}
    <label class="c6${aiWeak('dob') ? ' aiweak' : ''}">Date of birth ${aiWeak('dob') ? '<span class="aichk">check this</span> ' : ''}<span id="aiDobNote">${dobNote(f.dob)}</span><input id="ai_dob" type="date" min="1900-01-01" max="${esc(addDays(B(), -1))}" value="${esc(f.dob)}"></label>
    <label class="c6${aiWeak('expires') ? ' aiweak' : ''}">ID expires ${aiWeak('expires') ? '<span class="aichk">check this</span>' : ''}<input id="ai_expires" type="date" value="${esc(f.expires)}"></label></div>
  ${j.idType || j.issuer ? `<p class="hint">${esc(j.idType || 'ID')}${j.issuer ? ' · ' + esc(j.issuer) : ''}. The date of birth is kept on the reservation so the desk can check the guest's age.</p>` : ''}
  ${(j.hints || []).length && j.idRead ? `<div class="ainote">Tip for ${esc(j.issuer)} IDs: ${(j.hints || []).map(h => esc(h.text)).join(' ')}</div>` : ''}
  <div class="sec">Stay · from today, ${esc(dshort(j.bdate || B()))}</div><div class="grid">
    <label class="c12">Room type<select id="ai_type">${f.type ? '' : '<option value="">Pick a room type</option>'}${types.map(t => `<option value="${esc(t.code)}" ${t.code === f.type ? 'selected' : ''}>${esc(t.code)} · ${esc(t.name)}</option>`).join('')}</select></label>
    <label class="c6">Room<select id="ai_room"></select></label><label class="c3">Nights<input id="ai_nights" type="number" min="1" max="365" value="${esc(f.nights)}"></label><label class="c3">Adults<input id="ai_adults" type="number" min="1" max="20" value="${esc(f.adults)}"></label>
    <label class="c3">Children<input id="ai_children" type="number" min="0" max="20" value="${esc(f.children)}"></label><label class="c6">Rate a night <span id="aiWk"></span><input id="ai_rate" inputmode="decimal" placeholder="standard rate" value="${esc(f.rate)}"></label><label class="c3">Departure<input id="ai_depart" disabled></label></div>
  <div id="aiTot" class="aitot"></div><div id="aiWarn"></div>
  <div class="err" id="aiErr" role="alert"></div>
  <p class="hint">Payment is the normal step: after checking in, take the card on the guest folio. No card number is read or kept here.</p>
  <div class="mfoot aifoot"><button type="button" class="btn" data-aa="close">Cancel</button><button type="button" class="btn blue" data-aa="commit" data-mode="save">Save for the desk</button><button type="button" class="btn green" data-aa="commit" data-mode="now">Check in now</button></div>${(aiPaintPlan(), '')}`;
}
// Fills in what depends on the plan (rooms, rate, total) without touching the boxes the desk is typing in.
function aiPaintPlan() {
  setTimeout(() => {
    const p = AIX.plan, f = AIX.f, room = $('#ai_room'); if (!room) return;
    if (!p) { room.innerHTML = '<option value="">Pick a room type first</option>'; $('#aiTot').innerHTML = ''; $('#aiWarn').innerHTML = ''; $('#aiWk').innerHTML = ''; $('#ai_depart').value = ''; return; }
    const cw = { R: 'Clean', C: 'Clean', D: 'Dirty' };   // two states: Clean / Dirty (old Ready reads as Clean)
    room.innerHTML = p.rooms.length ? p.rooms.map(r => `<option value="${esc(r.no)}" ${r.no === f.room ? 'selected' : ''}>${esc(r.no)} · ${cw[r.cond] || ''}${r.accessible ? ' ♿' : ''}${otaTagC(r.no)}</option>`).join('') : '<option value="">No free room</option>';
    f.room = room.value; $('#ai_depart').value = dshort(p.depart);
    $('#ai_rate').placeholder = money(p.custom ? p.rate : p.rate) + (p.rateVaries && !p.custom ? ' (changes by night)' : '');
    $('#aiWk').innerHTML = p.weekly ? '<span class="badge g">Weekly rate</span>' : p.short ? '<span class="badge g">' + p.shortNights + '-night price</span>' : p.custom ? '<span class="badge a">typed</span>' : '';
    $('#aiTot').innerHTML = `<div><b>${p.nights}</b> night${p.nights === 1 ? '' : 's'} × <b>${money(p.rate)}</b>${p.rateVaries ? ' (average; it changes by night)' : ''} = ${money(p.subtotal)}</div><div>Tax ${money(p.tax)}</div><div class="aigrand">Total ${money(p.total)}</div>` + (p.weekly ? `<div class="hint">Weekly rate: stays of ${p.weeklyNights} nights or more get the weekly price on every night.</div>` : '');
    $('#aiWarn').innerHTML = (p.warnings || []).map(x => `<div class="ainote">${esc(x)}</div>`).join('');
  }, 0);
}
// The boxes that stop a check-in, top to bottom: [box, what to do].
function aiProblems() {
  const f = AIX.f, p = AIX.plan, out = [];
  if (!f.last) out.push(['#ai_last', 'Type the guest\'s last name.']);
  if (!f.type) out.push(['#ai_type', 'Pick the room type.']);
  else if (!(f.nights >= 1 && f.nights <= 365)) out.push(['#ai_nights', 'Type 1 to 365 nights.']);
  else if (p && !f.room) out.push(['#ai_room', 'No free room. Choose another room type or fewer nights.']);
  return out;
}
function aiGather() {   // what is in the boxes now
  const f = AIX.f; for (const k of ['last', 'first', 'addr1', 'city', 'state', 'zip', 'guestId', 'dob', 'expires', 'phone']) { const e = $('#ai_' + k); if (e) f[k] = e.value.trim(); }
  f.type = ($('#ai_type') || {}).value || ''; f.room = ($('#ai_room') || {}).value || f.room; f.nights = Math.round(Number(($('#ai_nights') || {}).value)) || 0; f.adults = Math.round(Number(($('#ai_adults') || {}).value)) || 1; f.children = Math.round(Number(($('#ai_children') || {}).value)) || 0; f.rate = ($('#ai_rate') || {}).value.trim();
}
function aiReplan(now) {
  clearTimeout(AIX.timer); const go = async () => {
    aiGather(); const f = AIX.f, my = ++AIX.seq;
    if (!f.type || !(f.nights >= 1 && f.nights <= 365)) { AIX.plan = null; return aiPaintPlan(); }
    const q = { type: f.type, nights: f.nights, adults: f.adults, children: f.children, room: f.room }; if (f.rate !== '') { const c = toCents(f.rate); if (Number.isFinite(c) && c >= 0) q.rate = c; }
    try { const j = await api('/ai/plan?' + new URLSearchParams(q)); if (my !== AIX.seq || !aiBox()) return; AIX.plan = j.plan; $('#aiErr').textContent = ''; } catch (e) { if (my !== AIX.seq) return; AIX.plan = null; $('#aiErr').textContent = e.message; }
    aiPaintPlan();
  };
  if (now) return go(); AIX.timer = setTimeout(go, 350);
}
async function aiCommit(mode) {
  aiGather(); const f = AIX.f, p = AIX.plan, err = $('#aiErr'); err.textContent = '';
  const bad = aiProblems(); if (bad.length) return fixBox(bad, '#aiErr', bad.length > 1 ? 'Fix the boxes marked in red.' : bad[0][1]);
  const rm = (p.rooms || []).find(r => r.no === f.room); let dirtyOk = false;
  if (mode === 'now' && rm && rm.cond === 'D') { if (!confirm('Room ' + f.room + ' is dirty. Check in anyway?')) return; dirtyOk = true; }
  if (mode === 'now' && !confirm('Check in ' + (f.first + ' ' + f.last).trim() + ' to room ' + f.room + ' now, for ' + f.nights + (f.nights === 1 ? ' night' : ' nights') + ' (total ' + money(p.total) + ')?')) return;
  const a = { mode, last: f.last, first: f.first, addr1: f.addr1, city: f.city, state: f.state, zip: f.zip, country: f.country, guestId: f.guestId, dob: f.dob, phone: f.phone, email: f.email || '', type: f.type, room: f.room, nights: f.nights, adults: f.adults, children: f.children,
    rate: f.rate !== '' && Number.isFinite(toCents(f.rate)) ? toCents(f.rate) : null, idImage: AIX.img || undefined, idType: AIX.read.idType, idExpires: f.expires || '', read: !!AIX.read.idRead, corr: aiCorr(), dirtyOk };
  for (const b of document.querySelectorAll('#aiBox .aifoot .btn')) b.disabled = true;
  try {
    let r; for (;;) { try { r = await op('aiCheckIn', a); break; } catch (e) { if (e.status === 428 && !a.dnrOk && await dnrAlert(e.message)) a.dnrOk = true; else { if (e.status === 428) e.message = 'Not rented: this guest is on the Do Not Rent list.'; throw e; } } }
    aiClose(); S = null; await refresh();
    if (r.mode === 'now') { toast('Checked in to room ' + r.room + '. Take the payment on the guest folio.'); await openRes(r.id); }
    else toast('Saved for the desk (room ' + r.room + '). It shows as "Ready at desk (AI)" on Arrivals and Home.');
  } catch (e) { for (const b of document.querySelectorAll('#aiBox .aifoot .btn')) b.disabled = false; if (!e.cancelled) err.textContent = e.message; }
}

/* ---------- the ID photo kept on file ---------- */
async function aiIdView(id, name) {
  const f = await api('/pcfile?id=' + id + '&kind=aiid');
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="aiIdBox"><div class="mbox aibox"><div class="mtitle thin">ID on file${name ? ' · ' + esc(name) : ''}</div><div class="xbody"><img class="aiidimg" src="${f.dataUrl}" alt="The guest's ID photo"><p class="hint">Looking at this picture is written down on the reservation (who and when). ${hkSeeOn() ? 'It is shown to you because the hotel allows it while the guest is in the house.' : 'Only the front desk, night auditor, manager and owner can see it.'}</p>
    <div class="mfoot">${S.me.master || ['owner', 'manager'].includes(S.me.role) ? `<button type="button" class="btn red" data-aa="idDel" data-id="${id}">Delete this ID photo</button>` : ''}${S.me.master || ['owner', 'manager', 'desk', 'night'].includes(S.me.role) ? `<button type="button" class="btn blue" data-aa="idPrint" data-id="${id}">Print</button>` : ''}<button type="button" class="btn" data-aa="idClose">Close</button></div></div></div></div>`);
}
// Print the ID photo (owner, Dec 4): only the card, not the desk around it (saves ink). The card is found in the picture by itself
// (the card is lighter than what it lies on); the desk can drag a box to fix it. Printed at about real card size, black and white by default.
// The print is written on the reservation.
// find the ID card in a photo: returns {x,y,w,h} as fractions of the picture (0..1), or null
function idFindCard(px, W, H) {
  const g = new Float32Array(W * H), hist = new Array(256).fill(0);
  for (let i = 0; i < W * H; i++) { const v = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) | 0; g[i] = v; hist[v]++; }
  let sum = 0, sumB = 0, wB = 0, best = 0, t = 128; for (let i = 0; i < 256; i++) sum += i * hist[i];
  for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = W * H - wB; if (!wF) break; sumB += i * hist[i]; const mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; t = i; } }
  const lab = new Int32Array(W * H), q = new Int32Array(W * H); let bestN = 0, bestL = 0, L = 0;
  for (let s = 0; s < W * H; s++) { if (lab[s] || g[s] <= t) continue; L++; let h = 0, e = 0; q[e++] = s; lab[s] = L; let n = 0;
    while (h < e) { const p = q[h++]; n++; const x = p % W, y = (p / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const np = ny * W + nx; if (!lab[np] && g[np] > t) { lab[np] = L; q[e++] = np; } } }
    if (n > bestN) { bestN = n; bestL = L; } }
  if (bestN < W * H * 0.04) return null;
  const rows = new Array(H).fill(0), cols = new Array(W).fill(0); for (let i = 0; i < W * H; i++) if (lab[i] === bestL) { rows[(i / W) | 0]++; cols[i % W]++; }
  const span = (a, f) => { const m = Math.max(...a), k = m * f; let lo = 0, hi = a.length - 1; while (lo < hi && a[lo] < k) lo++; while (hi > lo && a[hi] < k) hi--; return [lo, hi]; };
  const [y0, y1] = span(rows, 0.35), [x0, x1] = span(cols, 0.35), pad = 0.015;
  const b = { x: Math.max(0, x0 / W - pad), y: Math.max(0, y0 / H - pad), w: 0, h: 0 }; b.w = Math.min(1, (x1 + 1) / W + pad) - b.x; b.h = Math.min(1, (y1 + 1) / H + pad) - b.y;
  if (b.w * b.h > 0.92 || b.w < 0.15 || b.h < 0.1) return null; return b;
}
const IDPR = { box: null, full: null };
function aiIdPrint(id) {
  const img = $('#aiIdBox .aiidimg'); if (!img) return;
  const W0 = img.naturalWidth, H0 = img.naturalHeight, sc = Math.min(1, 240 / Math.max(W0, H0)), w = Math.max(1, Math.round(W0 * sc)), h = Math.max(1, Math.round(H0 * sc));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, w, h);
  let found = null; try { found = idFindCard(cx.getImageData(0, 0, w, h).data, w, h); } catch (e) { found = null; }
  IDPR.full = { x: 0, y: 0, w: 1, h: 1 }; IDPR.box = found || IDPR.full; IDPR.id = id; IDPR.img = img;
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="idprBox"><div class="mbox aibox"><div class="mtitle thin">Print the ID</div><div class="xbody">
    <p class="hint">${found ? 'The card is marked with the blue box. If it is not right, drag a new box around the card.' : 'Drag a box around the card so only the card prints.'}</p>
    <div class="idprwrap"><canvas id="idprCanvas"></canvas></div>
    <label class="chk"><input type="checkbox" id="idprBw" checked> Black and white (saves ink)</label>
    <div class="mfoot"><button type="button" class="btn" data-aa="idprWhole">Whole photo</button><button type="button" class="btn" data-aa="idprCancel">Cancel</button><button type="button" class="btn blue" data-aa="idprGo">Print</button></div></div></div></div>`);
  idprDraw(); idprDragInit();
}
function idprDraw() {
  const c = $('#idprCanvas'), img = IDPR.img; if (!c) return; const maxW = Math.min(520, window.innerWidth - 80), sc = Math.min(maxW / img.naturalWidth, 420 / img.naturalHeight);
  c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc); const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
  const b = IDPR.box, bx = b.x * c.width, by = b.y * c.height, bw = b.w * c.width, bh = b.h * c.height;
  x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, 0, c.width, by); x.fillRect(0, by + bh, c.width, c.height - by - bh); x.fillRect(0, by, bx, bh); x.fillRect(bx + bw, by, c.width - bx - bw, bh);
  x.strokeStyle = '#1a73e8'; x.lineWidth = 3; x.strokeRect(bx, by, bw, bh);
}
function idprDragInit() {
  const c = $('#idprCanvas'); let st = null; const pt = e => { const r = c.getBoundingClientRect(), t = e.touches ? e.touches[0] : e; return { x: Math.min(1, Math.max(0, (t.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (t.clientY - r.top) / r.height)) }; };
  const down = e => { e.preventDefault(); st = pt(e); }, move = e => { if (!st) return; e.preventDefault(); const p = pt(e), b = { x: Math.min(st.x, p.x), y: Math.min(st.y, p.y), w: Math.abs(p.x - st.x), h: Math.abs(p.y - st.y) }; if (b.w > 0.03 && b.h > 0.03) { IDPR.box = b; idprDraw(); } }, up = () => { st = null; };
  c.addEventListener('mousedown', down); c.addEventListener('mousemove', move); window.addEventListener('mouseup', up); c.addEventListener('touchstart', down, { passive: false }); c.addEventListener('touchmove', move, { passive: false }); c.addEventListener('touchend', up);
}
async function idprGo() {
  const img = IDPR.img, b = IDPR.box, sx = Math.round(b.x * img.naturalWidth), sy = Math.round(b.y * img.naturalHeight), sw = Math.max(1, Math.round(b.w * img.naturalWidth)), sh = Math.max(1, Math.round(b.h * img.naturalHeight));
  const c = document.createElement('canvas'); c.width = sw; c.height = sh; const x = c.getContext('2d'); x.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  if ($('#idprBw').checked) { const d = x.getImageData(0, 0, sw, sh), p = d.data; for (let i = 0; i < p.length; i += 4) { const v = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11; p[i] = p[i + 1] = p[i + 2] = v; } x.putImageData(d, 0, 0); }
  const src = c.toDataURL('image/jpeg', 0.92), id = IDPR.id; await op('idPrinted', { id: +id });
  const r = (S.res || []).find(x => x.id === +id) || (ED && ED.r && ED.r.id === +id ? ED.r : null) || {};
  const who = [r.first, r.last].filter(Boolean).join(' '), stay = r.arrive ? dshort(r.arrive) + ' to ' + dshort(r.depart) : '', wide = sw >= sh;
  $('#idprBox').remove();
  printHtml(`<div class="idprint"><h2>${esc(S.config.name || '')} · Guest ID on file</h2><p>${who ? '<b>' + esc(who) + '</b>' : ''}${r.conf ? ' · Account ' + esc(r.conf) : ''}${r.room ? ' · Room ' + esc(r.room) : ''}${stay ? ' · ' + esc(stay) : ''}</p><img class="${wide ? 'idw' : 'idt'}" src="${src}" alt="Guest ID"><p class="small">Printed ${esc(new Date().toLocaleString())} by ${esc(S.me.name || S.me.username || '')}. Keep this page safe and shred it when it is no longer needed.</p></div>`);
}
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.closest || !t.closest('#aiBox')) return;
  if (t.id === 'aiFile' || t.id === 'aiFile2') return run(() => aiPick(t.files && t.files[0]));
  if (t.id === 'ai_type') { AIX.f.room = ''; }
  if (/^ai_(type|room|nights|adults|children|rate)$/.test(t.id)) aiReplan(true);
});
document.addEventListener('input', e => { const t = e.target; if (t && t.id === 'ai_dob') { const n = $('#aiDobNote'); if (n) n.innerHTML = dobNote(t.value); } if (t && t.id && /^ai_(nights|adults|children|rate)$/.test(t.id) && t.closest && t.closest('#aiBox')) aiReplan(false); });
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-aa]'); if (!el) return; e.preventDefault(); const a = el.dataset.aa;
  if (a === 'open') return typeof lvGate === 'function' ? lvGate(aiOpen) : aiOpen();   // setupguide.js: a private hotel that is not live is warned before its first check-in
  if (a === 'close') return aiClose();
  if (a === 'wcam') return wcOpen(el.dataset.for);
  if (a === 'wcShot') return wcShot();
  if (a === 'wcRetake') return wcRetake();
  if (a === 'wcUse') return run(wcUse);
  if (a === 'wcCancel') return wcClose();
  if (a === 'usual') { aiClose(); return openNew('walkin'); }
  if (a === 'read') return run(aiRead);
  if (a === 'scan') return aiScanOpen();
  if (a === 'scanX') { const b = $('#aiScanX'); if (b) b.remove(); return; }
  if (a === 'scanUse') return aiScanTry(true);
  if (a === 'scanClear') { AIX.scan = null; const o = $('#aiScanOk'); if (o) o.innerHTML = ''; return; }
  if (a === 'commit') return run(() => aiCommit(el.dataset.mode));
  if (a === 'idView') return run(() => aiIdView(el.dataset.id, el.dataset.name));
  if (a === 'idPrint') return run(() => aiIdPrint(el.dataset.id));
  if (a === 'idprGo') return run(idprGo);
  if (a === 'idprCancel') { const b = $('#idprBox'); if (b) b.remove(); return; }
  if (a === 'idprWhole') { IDPR.box = IDPR.full; return idprDraw(); }
  if (a === 'idClose') { const b = $('#aiIdBox'); if (b) b.remove(); return; }
  if (a === 'idDel') return run(async () => { if (!confirm('Delete this ID photo for good?')) return; await op('pcClear', { id: +el.dataset.id, kind: 'aiid' }); const b = $('#aiIdBox'); if (b) b.remove(); toast('ID photo deleted.'); if (ED && ED.r.id === +el.dataset.id) { ED.r.aiId = false; idpPaint(); } S = null; await refresh(); });
  if (a === 'idpRemove') return run(async () => { if (!confirm('Remove this ID photo for good?')) return; await op('pcClear', { id: +el.dataset.id, kind: 'aiid' }); if (ED && ED.r.id === +el.dataset.id) ED.r.aiId = false; const row = S.res.find(x => x.id === +el.dataset.id); if (row) row.aiId = false; toast('ID photo removed.'); idpPaint(); });
  if (a === 'idpDrop') { if (ED) ED.idPending = ''; return idpPaint(); }
});
