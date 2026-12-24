// Hotel Desk: tablet check-in kiosk (Dec 20 2026, NOT live). Two parts in one file, loaded after phone.js:
//   1. Staff: Manage menu > "Kiosk check-ins": the waiting list (Approve / Decline), start the kiosk on this tablet, and (managers) the kiosk settings.
//   2. Guest: the kiosk screens (find the stay, scan the ID, photo, sign, pay, thanks). While the kiosk runs the whole page is these screens only;
//      leaving needs a manager PIN (the tiny "Staff" link). The page clears itself after 2 minutes without a touch.
// Server: cloud/src/hotel-kiosk.js. The guest screens talk to /hotel/book/<slug>/api/kiosk with a secret kiosk token (not the staff cookie);
// only the terminal's answer goes through the staff session (the existing cardResult), so a leaked token can never post a payment.
// Loaded after app.js / card.js / phone.js: uses esc, money, api, op, run, toast, $, appBridge, parseLicense, S. Every button uses data-ki="...".
'use strict';
const KI = { tok: '', slug: '', idleSec: 120, step: '', d: null, idle: 0, tick: 0, poll: 0, scanning: false, count: 0, info: null, list: null, win: false, timer: 0, ask: null };
const KI_STORE = 'hd_kiosk';
const kiOn = () => !!KI.tok;
(function kiLoad() { try { const j = JSON.parse(localStorage.getItem(KI_STORE) || 'null'); if (j && j.tok && j.exp > Date.now()) { KI.tok = j.tok; KI.slug = j.slug; KI.idleSec = j.idleSec || 120; document.body.classList.add('kiosk'); } else localStorage.removeItem(KI_STORE); } catch (e) { /* no kiosk */ } })();
const kiBridge = () => { try { const b = appBridge(); return b && typeof b.kioskMode !== 'undefined' ? b : null; } catch (e) { return null; } };
const kiPin = () => { try { return localStorage.getItem('hd_kiosk_pin') !== '0'; } catch (e) { return true; } };

/* ================= the guest's door ================= */
async function kiCall(act, body) {
  const r = await fetch('/hotel/book/' + encodeURIComponent(KI.slug) + '/api/kiosk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: KI.tok, act, sid: KI.d && KI.d.sid, ...(body || {}) }) });
  let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
  if (!r.ok) { if (r.status === 401) { kiStopped(); } const e = new Error(j.error || 'Please see the front desk.'); e.status = r.status; throw e; }
  return j;
}
function kiStopped() { KI.step = 'stopped'; KI.d = {}; kiDraw(); }
const kiEsc = s => esc(s);

/* ================= guest screens ================= */
function kiPaint() { if (!$('#kiroot')) { $('#app').innerHTML = '<div id="kiroot" class="kiroot"><div id="kibody" class="kibody"></div><a href="#" class="kistaff" data-ki="staff">Staff</a><div id="kiover"></div></div>'; if (!KI.step || KI.step === 'stopped') kiReset(); else kiDraw(); kiArm(); } }
function kiReset(msg) {
  clearTimeout(KI.poll); const was = KI.d; if (was && was.ecr && was.pay === 'waiting') { try { kiCall('paycancel').then(x => { if (x.send && kiApp()) kiApp().cardCancel(JSON.stringify(x.send)); }).catch(() => {}); } catch (e) { /* the terminal times out by itself */ } }
  KI.d = { msg: msg || '' }; KI.step = 'find'; KI.scanning = false; kiDraw(); kiArm();   // nothing of the last guest stays in memory or on the screen
}
function kiArm() {   // 2 minutes without a touch: start over. Waiting for the card terminal is not "idle" (the guest is busy there).
  clearInterval(KI.tick); KI.idle = Date.now();
  KI.tick = setInterval(() => {
    if (!kiOn()) return clearInterval(KI.tick);
    const quiet = (Date.now() - KI.idle) / 1000, d = KI.d || {}, busy = d.pay === 'waiting' || KI.scanning;
    if ($('#ki_pin') && quiet < 60) return;   // staff are typing the PIN: this clock must not clear their window (it did, every second)
    if (KI.step === 'find' && !d.last && !d.key) { const o = $('#kiover'); if (o) o.innerHTML = ''; return; }
    if (busy) { KI.idle = Date.now(); return; }
    const left = Math.ceil(KI.idleSec - quiet), o = $('#kiover'); if (o) o.innerHTML = left <= 20 && KI.step !== 'done' ? '<div class="kiwarn">Still there? Touch the screen to keep going (' + left + ')</div>' : '';
    if (quiet >= KI.idleSec) kiReset(KI.step === 'done' ? '' : 'The screen was cleared because nobody touched it.');
  }, 1000);
}
['pointerdown', 'keydown', 'input'].forEach(ev => document.addEventListener(ev, () => { KI.idle = Date.now(); }, true));
const kiHead = t => `<div class="kihead">${kiEsc((S && S.config && S.config.name) || 'Welcome')}</div>${t ? `<h1 class="kih1">${t}</h1>` : ''}`;
const kiSteps = () => { const st = (KI.d && KI.d.steps) || {}, l = []; if (st.scan !== 'off') l.push('scan'); if (st.photo !== 'off') l.push('photo'); l.push('sign'); if (st.pay !== 'off' && KI.d.due > 0) l.push('pay'); return l; };
function kiNext() { const l = kiSteps(), i = l.indexOf(KI.step); KI.step = i >= 0 && i + 1 < l.length ? l[i + 1] : 'review'; if (KI.step === 'review') return kiFinish(); kiDraw(); }
function kiDraw() {
  const b = $('#kibody'); if (!b) return; const d = KI.d || {}, st = d.steps || {}; let h = '';
  const prog = () => { const l = kiSteps(), i = l.indexOf(KI.step); return i < 0 ? '' : `<div class="kiprog">Step ${i + 1} of ${l.length}</div>`; };
  const skip = (k, label) => st[k] === 'ask' ? `<button type="button" class="kibtn ghost" data-ki="skip">${label}</button>` : '';
  if (KI.step === 'stopped') h = kiHead('This check-in screen is not running') + '<p class="kip">Please see the front desk.</p>';
  else if (KI.step === 'find') h = kiHead('Welcome! Let\'s get you checked in') + `<p class="kip">Type your last name and your confirmation number (or the date you arrive).</p>${d.msg ? `<p class="kierr" role="alert">${kiEsc(d.msg)}</p>` : ''}
    <label class="kilab">Last name<input id="ki_last" class="kiin" autocomplete="off" autocapitalize="words" value="${kiEsc(d.last || '')}"></label>
    <label class="kilab">Confirmation number, or arrival date (like 12/20)<input id="ki_key" class="kiin" autocomplete="off" value="${kiEsc(d.key || '')}"></label>
    <button type="button" class="kibtn" data-ki="find">Find my reservation</button><p class="kismall">Have a problem? The front desk is happy to help.</p>`;
  else if (KI.step === 'confirm') h = kiHead(`Hello, ${kiEsc(d.first || 'guest')}!`) + `<div class="kicard"><div class="kibig">${kiEsc(d.typeName)}</div><div>${kiEsc(dlong(d.arrive))} to ${kiEsc(dlong(d.depart))}</div><div>${d.nights} ${d.nights === 1 ? 'night' : 'nights'} · ${d.adults} ${d.adults === 1 ? 'guest' : 'guests'}</div></div>
    <p class="kip">Is this your stay?</p><div class="kirow"><button type="button" class="kibtn" data-ki="yes">Yes, that\'s me</button><button type="button" class="kibtn ghost" data-ki="no">No, go back</button></div>`;
  else if (KI.step === 'scan') h = kiHead('Scan your ID') + prog() + `<p class="kip">Hold the <b>back of your driver license</b> (the card with the long barcode) in front of the camera.</p>${d.msg ? `<p class="kierr" role="alert">${kiEsc(d.msg)}</p>` : ''}${d.scanned ? '<p class="kiok">✓ Your ID was read.</p>' : ''}
    <div class="kirow"><button type="button" class="kibtn" data-ki="scan">${d.scanned ? 'Scan again' : 'Scan my ID'}</button>${d.scanned ? '<button type="button" class="kibtn green" data-ki="next">Continue</button>' : skip('scan', 'Skip, I will show it at the desk')}</div>`;
  else if (KI.step === 'photo') h = kiHead('Photo of your ID') + prog() + `<p class="kip">Take a clear photo of the <b>front of your ID</b>.</p>${d.msg ? `<p class="kierr" role="alert">${kiEsc(d.msg)}</p>` : ''}${d.photoDone ? '<p class="kiok">✓ Photo saved.</p>' : ''}
    <div class="kirow"><label class="kibtn" for="ki_photo">${d.photoDone ? 'Take it again' : 'Take a photo'}</label><input id="ki_photo" type="file" accept="image/*" capture="environment" class="kihide">${d.photoDone ? '<button type="button" class="kibtn green" data-ki="next">Continue</button>' : skip('photo', 'Skip, I will show it at the desk')}</div>`;
  else if (KI.step === 'sign') h = kiHead('Read and sign') + prog() + `<div class="kipol">${(d.policies || []).map(x => `<p>${kiEsc(x)}</p>`).join('')}${String(d.regText || '').split(/\n+/).filter(x => x.trim()).map(x => `<p>${kiEsc(x)}</p>`).join('')}</div>
    <label class="kichk"><input type="checkbox" id="ki_agree"> I have read this and I agree.</label>${d.msg ? `<p class="kierr" role="alert">${kiEsc(d.msg)}</p>` : ''}
    <div class="kisig" id="ki_sigbox"><canvas id="ki_sig" width="900" height="260" aria-label="Sign here"></canvas><span class="kisighint">Sign here with your finger</span></div>
    <div class="kirow"><button type="button" class="kibtn ghost" data-ki="sigclear">Clear</button><button type="button" class="kibtn green" data-ki="sign">Continue</button></div>`;
  else if (KI.step === 'pay') h = kiHead('Payment') + prog() + `<div class="kicard"><div>Amount due now</div><div class="kibig">$${money(d.due)}</div></div>${kiPayHtml(d, skip)}`;
  else if (KI.step === 'done') h = kiHead(d.state === 'declined' ? '' : 'Thank you!') + (d.state === 'declined' ? `<h1 class="kih1">${kiEsc(d.message || 'Please see the front desk.')}</h1>` : d.state === 'approved' ? `<p class="kip kibigp">You are checked in. Enjoy your stay!${d.room ? ` Your room is <b>${kiEsc(d.room)}</b>.` : ''}</p>` : `<p class="kip kibigp">The front desk will hand you your key.</p>`) + '<button type="button" class="kibtn ghost" data-ki="again">Start over for the next guest</button>';
  b.innerHTML = h; if (KI.step === 'sign') kiSigPad(); if (KI.step === 'find' && !('ontouchstart' in window)) { const f = $('#ki_last'); if (f) f.focus(); }
}
function kiPayHtml(d, skip) {
  const p = d.pay || 'none', st = d.steps || {};
  if (p === 'waiting') return `<p class="kip kibigp">Follow the card terminal.<br>Tap, insert or swipe your card.</p><div class="kirow"><button type="button" class="kibtn ghost" data-ki="paycancel">Cancel</button></div>`;
  if (p === 'approved') return `<p class="kiok kibigp">✓ ${kiEsc(d.payMsg || 'Your payment went through.')}</p><div class="kirow"><button type="button" class="kibtn green" data-ki="next">Continue</button></div>`;
  return `${d.payMsg ? `<p class="kierr" role="alert">${kiEsc(d.payMsg)}</p>` : ''}<div class="kirow"><button type="button" class="kibtn" data-ki="pay">${p === 'none' ? 'Pay on the card terminal' : 'Try again'}</button>${st.pay === 'ask' ? '<button type="button" class="kibtn ghost" data-ki="skip">I will pay at the front desk</button>' : ''}</div>`;
}
function kiSigPad() {
  const cv = $('#ki_sig'), box = $('#ki_sigbox'); if (!cv) return; const ctx = cv.getContext('2d'); ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111'; let down = false, last = null;
  KI.d.sigDrawn = false; KI.sigClear = () => { ctx.clearRect(0, 0, cv.width, cv.height); KI.d.sigDrawn = false; box.classList.remove('has'); };
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  cv.addEventListener('pointerdown', e => { e.preventDefault(); down = true; last = pos(e); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } ctx.beginPath(); ctx.arc(last[0], last[1], 2, 0, 6.3); ctx.fill(); KI.d.sigDrawn = true; box.classList.add('has'); });
  cv.addEventListener('pointermove', e => { if (!down) return; e.preventDefault(); const p = pos(e); ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p; });
  const up = () => { down = false; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
}
const kiErr = (m) => { if (KI.d) KI.d.msg = m; kiDraw(); };
async function kiFind() {
  const last = ($('#ki_last') || {}).value || '', key = ($('#ki_key') || {}).value || ''; KI.d.last = last; KI.d.key = key; KI.d.msg = '';
  try {
    const r = await kiCall('find', { last, key });
    if (r.waiting) { KI.d = { msg: r.message }; return kiDraw(); }
    KI.d = { sid: r.sid, first: r.first, last: r.last, arrive: r.arrive, depart: r.depart, nights: r.nights, typeName: r.typeName, adults: r.adults, steps: r.steps, due: r.due, policies: r.policies, regText: r.regText, pay: 'none' }; KI.step = 'confirm'; kiDraw();
  } catch (e) { if (e.status === 401) return; KI.d.msg = e.message; kiDraw(); }
}
async function kiSign() {
  const cv = $('#ki_sig'); if (!KI.d.sigDrawn) return kiErr2('Please sign in the box.'); if (!($('#ki_agree') || {}).checked) return kiErr2('Please tick the box to say you agree.');
  try { await kiCall('sign', { agree: true, signature: cv.toDataURL('image/png') }); KI.d.msg = ''; kiNext(); } catch (e) { if (e.status !== 401) kiErr2(e.message); }
}
function kiErr2(m) { const keep = KI.d.sigDrawn; let e = $('.kierr', $('#kibody')); if (!e) { $('#kibody').insertAdjacentHTML('beforeend', '<p class="kierr" role="alert"></p>'); e = $('.kierr', $('#kibody')); } e.textContent = m; void keep; }
async function kiFinish() {
  try { const r = await kiCall('finish'); KI.step = 'done'; KI.d.state = 'waiting'; KI.d.message = r.message; kiDraw(); kiWatch(0); }
  catch (e) { if (e.status === 401) return; KI.step = KI.d.due > 0 && (KI.d.steps || {}).pay !== 'off' ? 'pay' : 'sign'; KI.d.msg = e.message; KI.d.payMsg = e.message; kiDraw(); }
}
function kiWatch(n) {   // after "Thank you": show Approved / Please see the front desk when staff answer; the screen then clears itself
  clearTimeout(KI.poll); if (KI.step !== 'done') return;
  KI.poll = setTimeout(async () => {
    try { const r = await kiCall('status'); if (r.state !== 'waiting') { KI.d.state = r.state; KI.d.message = r.message; KI.d.room = r.room; kiDraw(); KI.idle = Date.now() - (KI.idleSec - 30) * 1000; return; } } catch (e) { /* try again */ }
    if (n < 40) kiWatch(n + 1);
  }, 3000);
  if (n === 0) KI.idle = Date.now() - (KI.idleSec - 45) * 1000;   // the thank-you screen stays about 45 seconds
}
// ---- the app: ID barcode, photo, card terminal
const kiApp = () => { try { const b = appBridge(); return b && typeof b.cardSale !== 'undefined' ? b : null; } catch (e) { return null; } };
function kiScan() {
  const b = appBridge(); if (!b || typeof b.scanId === 'undefined') return kiErr('The ID scanner works in the Hotel Desk app on the tablet. Please see the front desk.');
  KI.scanning = true; try { b.scanId(); } catch (e) { KI.scanning = false; kiErr('The scanner would not start. Please see the front desk.'); }
}
async function kiScanGot(text, err) {
  KI.scanning = false; if (err || !text) { if (err && err !== 'Cancelled') kiErr(err); return; }
  const g = typeof parseLicense === 'function' ? parseLicense(text) : {}; if (!g.last) return kiErr('That did not read as an ID barcode. Scan the large barcode on the back of the card.');
  try { await kiCall('scan', { scan: { first: g.first, last: g.last, addr1: g.addr1, city: g.city, state: g.state, zip: g.zip, guestId: g.guestId, dob: g.dob, expires: g.expires, idType: g.idType } }); KI.d.scanned = true; KI.d.msg = ''; kiDraw(); }   // the raw barcode text is never sent or kept: only these fields
  catch (e) { if (e.status !== 401) kiErr(e.message); }
}
function kiPhoto(f) {
  if (!f) return; const rd = new FileReader();
  rd.onload = () => { const img = new Image(); img.onload = async () => {
    const k = Math.min(1, 1400 / Math.max(img.width, img.height)), cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); let out = '';
    for (const q of [0.82, 0.7, 0.55, 0.4]) { const u = cv.toDataURL('image/jpeg', q); if (u.length * 0.75 < 700 * 1024) { out = u; break; } }
    if (!out) return kiErr('That picture is too big. Please try again.');
    try { await kiCall('photo', { image: out }); KI.d.photoDone = true; KI.d.msg = ''; kiDraw(); } catch (e) { if (e.status !== 401) kiErr(e.message); } };
    img.onerror = () => kiErr('That picture could not be opened. Please try again.'); img.src = rd.result; };
  rd.readAsDataURL(f);
}
async function kiPay() {
  try {
    const r = await kiCall('paystart'); KI.d.pay = r.pay; KI.d.payMsg = r.message || ''; kiDraw();
    if (r.send && r.pay === 'waiting') { const b = kiApp(); if (!b) { KI.d.payMsg = 'The card terminal works in the Hotel Desk app on the tablet. Please see the front desk.'; KI.d.pay = 'none'; kiDraw(); return; } b.cardSale(JSON.stringify(r.send)); }
    kiPayWatch();
  } catch (e) { if (e.status === 401) return; KI.d.pay = 'none'; KI.d.payMsg = e.message; kiDraw(); }
}
function kiPayWatch() {
  clearTimeout(KI.poll); KI.poll = setTimeout(async () => {
    if (KI.step !== 'pay') return;
    try { const r = await kiCall('paystatus'); const was = KI.d.pay; KI.d.pay = r.pay; KI.d.payMsg = r.message; if (r.pay !== was) kiDraw(); if (r.pay === 'approved' || r.pay === 'partial') KI.idle = Date.now(); } catch (e) { /* try again */ }
    if (KI.d.pay === 'waiting') kiPayWatch();
  }, 1500);
}
// The card terminal answers the app, the app calls this: it goes to the server through the SIGNED-IN desk session (card.js does the same for the desk).
async function kiCardResult(json) {
  let m; try { m = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { return; } if (!m || !m.ecr || m.op === 'cancel') return;
  try { await api('/op', { op: 'cardResult', a: { ecr: m.ecr, op: m.op === 'lookup' ? 'lookup' : '', result: m.result } }); } catch (e) { /* the page keeps asking; the desk sees the payment as unknown */ }
  if (KI.step === 'pay') kiPayWatch();
}

/* ================= leaving the kiosk (manager PIN) ================= */
function kiStaffPin() {
  $('#kiover').innerHTML = `<div class="kimask"><div class="kipin"><h2>Staff only</h2><p>Type a manager PIN to leave the kiosk.</p><input id="ki_pin" class="kiin" type="password" inputmode="numeric" autocomplete="off" maxlength="8"><p class="kierr" id="ki_pinerr" role="alert"></p>
    <div class="kirow"><button type="button" class="kibtn ghost" data-ki="pincancel">Back</button><button type="button" class="kibtn" data-ki="pinok">Leave kiosk</button></div></div></div>`; setTimeout(() => { const i = $('#ki_pin'); if (i) i.focus(); }, 50);
}
async function kiLeave() {
  const pin = ($('#ki_pin') || {}).value || '', e = $('#ki_pinerr'); if (!pin) { if (e) e.textContent = 'Type the PIN.'; return; }
  try { await api('/op', { op: 'kioskEnd', a: { token: KI.tok, pin } }); } catch (x) { if (x.status !== 401) { if (e) e.textContent = x.message; return; } /* signed out already: the kiosk stops, the sign-in page shows */ }
  kiExit(); location.reload();
}
function kiExit() {
  clearInterval(KI.tick); clearTimeout(KI.poll); KI.tok = ''; KI.d = null; KI.step = ''; localStorage.removeItem(KI_STORE); document.body.classList.remove('kiosk'); const b = kiBridge(); if (b) { try { b.kioskMode(false, false); } catch (e) { /* fine */ } }
}

/* ================= staff: the Kiosk window ================= */
const kiWho = r => (r.last || '') + (r.first ? ', ' + r.first : '');
async function kwOpen() { KI.win = true; KI.list = null; kwDraw(); await kwLoad(); }
async function kwLoad() { try { const [i, l] = await Promise.all([api('/kiosk/info'), api('/kiosk/list')]); KI.info = i; KI.list = l.list; KI.count = l.list.length; } catch (e) { KI.err = e.message; } kwDraw(); clearTimeout(KI.timer); if (KI.win) KI.timer = setTimeout(kwLoad, 15000); }
function kwClose() { KI.win = false; clearTimeout(KI.timer); const w = $('#kiw'); if (w) w.remove(); }
function kwCard(w) {
  const r = w.res, p = w.pay, warn = (w.warn || []).map(x => `<div class="kiwwarn">⚠ ${esc(x)}</div>`).join('');
  const payTxt = p ? (['approved', 'partial'].includes(p.status) ? `<span class="badge g">Paid $${money(p.approved)}${p.brand ? ' · ' + esc(p.brand) + (p.last4 ? ' …' + esc(p.last4) : '') : ''}</span>${p.status === 'partial' ? ' <span class="badge r">partial</span>' : ''}` : `<span class="badge r">Payment ${esc(p.status)}</span>`) : (w.due > 0 ? `<span class="badge a">Not paid: $${money(w.due)} due</span>` : '<span class="badge">Nothing due</span>');
  const roomPick = r.room ? `Room <b>${esc(r.room)}</b>` : (w.rooms.length ? `<label>Room <select data-kiroom="${esc(w.id)}"><option value="">Pick a room…</option>${w.rooms.map(x => `<option value="${esc(x)}">${esc(x)}${otaTagWord(x)}</option>`).join('')}</select></label>` : '<span class="err">No ready room of this type. Open the reservation to pick one.</span>');
  return `<div class="kiwc" data-kic="${esc(w.id)}"><div class="kiwtop"><b>${esc(kiWho(r))}</b> <span class="hint">conf ${esc(r.conf)} · ${esc(dshort(r.arrive))} to ${esc(dshort(r.depart))} · ${esc(r.type)}${w.later ? ' · <b>arrives later</b>' : ''}</span></div>
    <div class="kiwrow">${roomPick}${w.scan ? `<span class="badge g">ID scanned: ${esc(w.scan.name)} ${esc(w.scan.state || '')}</span>` : '<span class="badge a">ID not scanned</span>'}${w.photo ? `<a href="#" data-ki="pic" data-id="${esc(w.id)}" data-kind="id">ID photo</a>` : ''}${w.sig ? `<a href="#" data-ki="pic" data-id="${esc(w.id)}" data-kind="sig">Signature</a>` : '<span class="badge a">Not signed</span>'}${payTxt}</div>${warn}
    <div class="kiwpic" id="kipic_${esc(w.id)}"></div>
    <div class="kiwact"><button type="button" class="btn green" data-ki="approve" data-id="${esc(w.id)}">Approve and check in</button><button type="button" class="btn red" data-ki="declineAsk" data-id="${esc(w.id)}">Decline</button></div>
    <div class="kiwdec" id="kidec_${esc(w.id)}" hidden><input id="kiwhy_${esc(w.id)}" placeholder="Why? (the guest is only told to see the front desk)" maxlength="200"><button type="button" class="btn red" data-ki="decline" data-id="${esc(w.id)}">Decline now</button>${p && ['approved', 'partial'].includes(p.status) ? '<div class="kiwwarn">The guest already paid $' + money(p.approved) + ' at the kiosk. Void or refund it from the folio after declining.</div>' : ''}</div></div>`;
}
function kwSettings() {
  const I = KI.info; if (!I || !I.canEdit) return ''; const s = I.settings, sel = (k, v) => ['off', 'ask', 'required'].map(x => `<option value="${x}" ${v === x ? 'selected' : ''}>${{ off: 'Do not ask', ask: 'Ask (guest may skip)', required: 'Required' }[x]}</option>`).join('');
  return `<div class="kiwset"><h3>Kiosk settings (managers)</h3><label class="chk"><input type="checkbox" id="kis_on" ${s.on ? 'checked' : ''}> Kiosk is on</label><div class="grid">
    <label class="c4">Scan the back of the license<select id="kis_scan">${sel('scan', s.scan)}</select></label><label class="c4">Photo of the ID<select id="kis_photo">${sel('photo', s.photo)}</select></label><label class="c4">Pay the deposit at the kiosk<select id="kis_pay">${sel('pay', s.pay)}</select></label>
    ${I.terminals.length > 1 ? `<label class="c4">Card terminal<select id="kis_term">${I.terminals.map(t => `<option value="${esc(t.id)}" ${t.id === s.term ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : ''}</div>
    <label class="chk"><input type="checkbox" id="kis_room" ${s.showRoom ? 'checked' : ''}> After staff approve, show the room number on the kiosk (otherwise: "the front desk will hand you your key")</label>
    <div class="mfoot"><button type="button" class="btn" data-ki="stopall">Stop every kiosk</button><button type="button" class="btn blue" data-ki="saveset">Save settings</button></div>
    <p class="hint">The amount to pay is the hotel's own deposit rule (Setup > Rules > Fees) minus what is already paid. Guests cannot type an amount. ${I.tablets && I.tablets.length ? 'Kiosks running now: ' + I.tablets.map(t => esc(t.by)).join(', ') + '.' : 'No kiosk is running now.'}</p></div>`;
}
function kwDraw() {
  if (!KI.win) return; const I = KI.info, L = KI.list;
  const body = `<div class="mtitle thin">Kiosk check-ins</div><p class="hint">Guests check themselves in on the tablet. <b>Nothing is checked in until you press Approve.</b></p>
    <div class="kiwstart">${I && I.settings.on ? `<button type="button" class="btn green" data-ki="start">Start the kiosk on this tablet</button> <span class="hint">${I.pin ? 'Leaving the kiosk needs a manager PIN.' : '<b>A manager must set a PIN first (Setup > Cashier Security).</b>'}</span>` : '<span class="hint">The kiosk is turned off.' + (I && I.canEdit ? ' Turn it on below.' : ' Ask a manager to turn it on.') + '</span>'}</div>
    <h3>Waiting for the front desk${L ? ' (' + L.length + ')' : ''}</h3>${KI.err ? `<p class="err">${esc(KI.err)}</p>` : ''}${!L ? '<p class="hint">Loading…</p>' : L.length ? L.map(kwCard).join('') : '<p class="hint">Nobody is waiting.</p>'}${kwSettings()}
    <div class="mfoot"><button type="button" class="btn" data-ki="refresh">Refresh</button><button type="button" class="btn" data-ki="winclose">Close</button></div>`;
  let box = $('#kiw'); if (!box) { $('#modal').insertAdjacentHTML('beforeend', '<div class="mback" id="kiw" style="z-index:55"><div class="mbox" id="kiwbox"></div></div>'); box = $('#kiw'); }
  const keep = box.scrollTop, y = $('#kiwbox'); const ae = document.activeElement && document.activeElement.id, vals = {}; box.querySelectorAll('[id^=kiwhy_]').forEach(i => { vals[i.id] = i.value; }); const open = [...box.querySelectorAll('.kiwdec:not([hidden])')].map(x => x.id);
  y.innerHTML = body; box.scrollTop = keep; for (const [k, v] of Object.entries(vals)) { const i = $('#' + k); if (i) i.value = v; } for (const id of open) { const x = $('#' + id); if (x) x.hidden = false; } if (ae && $('#' + ae)) $('#' + ae).focus();
}
async function kwApprove(id, btn) {
  const sel = $(`[data-kiroom="${id}"]`), a = { id }; if (sel && sel.value) a.room = sel.value; if (btn) btn.disabled = true;
  try {
    for (let i = 0; i < 3; i++) { try { await op('kioskApprove', a); toast('Checked in.'); break; } catch (e) { if (e.cancelled) return; if (e.status === 412 && !a.dirtyOk && confirm(e.message)) { a.dirtyOk = true; continue; } if (e.status === 428 && !a.dnrOk && typeof dnrAlert === 'function' && await dnrAlert(e.message)) { a.dnrOk = true; continue; } throw e; } }
    await refresh(); await kwLoad();
  } catch (e) { toast(e.message, true); if (btn) btn.disabled = false; }
}
async function kiStart() {
  try { const r = await op('kioskStart', {}); KI.tok = r.token; KI.slug = r.slug; KI.idleSec = r.idleSec || 120; localStorage.setItem(KI_STORE, JSON.stringify({ tok: r.token, slug: r.slug, idleSec: KI.idleSec, exp: r.expires })); kwClose(); document.body.classList.add('kiosk'); KI.step = ''; const b = kiBridge(); if (b) { try { b.kioskMode(true, kiPin()); } catch (e) { /* fine */ } } $('#app').innerHTML = ''; kiPaint(); }
  catch (e) { toast(e.message, true); }
}
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-ki]'); if (!el) return; e.preventDefault(); const a = el.dataset.ki, id = el.dataset.id;
  if (kiOn()) {   // ---- guest screens
    KI.idle = Date.now();
    if (a === 'find') return kiFind(); if (a === 'no') { KI.d = { msg: '' }; KI.step = 'find'; return kiDraw(); }
    if (a === 'yes') { KI.step = ''; const l = kiSteps(); KI.step = l[0]; return kiDraw(); }
    if (a === 'next' || a === 'skip') return kiNext(); if (a === 'scan') return kiScan(); if (a === 'sign') return kiSign(); if (a === 'sigclear') return KI.sigClear && KI.sigClear();
    if (a === 'pay') return kiPay(); if (a === 'paycancel') { try { const x = await kiCall('paycancel'); if (x.send && kiApp()) kiApp().cardCancel(JSON.stringify(x.send)); } catch (z) { /* the terminal times out */ } return; }
    if (a === 'again') return kiReset(); if (a === 'staff') return kiStaffPin(); if (a === 'pincancel') { $('#kiover').innerHTML = ''; return; } if (a === 'pinok') return kiLeave();
    return;
  }
  if (a === 'open') return kwOpen(); if (a === 'winclose') return kwClose(); if (a === 'refresh') return kwLoad(); if (a === 'start') return kiStart();
  if (a === 'approve') return kwApprove(id, el);
  if (a === 'declineAsk') { const x = $('#kidec_' + id); if (x) { x.hidden = !x.hidden; const i = $('#kiwhy_' + id); if (i && !x.hidden) i.focus(); } return; }
  if (a === 'decline') { try { const r = await op('kioskDecline', { id, why: ($('#kiwhy_' + id) || {}).value || '' }); toast(r.paid ? 'Declined. The guest paid at the kiosk: void or refund it from the folio.' : 'Declined.'); await kwLoad(); } catch (x) { toast(x.message, true); } return; }
  if (a === 'pic') { try { const r = await api('/kiosk/pic?id=' + encodeURIComponent(id) + '&kind=' + el.dataset.kind), box = $('#kipic_' + id); if (box) box.innerHTML = `<img class="kipic" alt="${el.dataset.kind === 'id' ? 'ID photo' : 'Signature'}" src="${esc(r.dataUrl)}">`; } catch (x) { toast(x.message, true); } return; }
  if (a === 'saveset') { try { const s = { on: $('#kis_on').checked, scan: $('#kis_scan').value, photo: $('#kis_photo').value, pay: $('#kis_pay').value, showRoom: $('#kis_room').checked }; if ($('#kis_term')) s.term = $('#kis_term').value; await op('kioskSet', { settings: s }); toast('Saved.'); await kwLoad(); } catch (x) { toast(x.message, true); } return; }
  if (a === 'stopall') { if (!confirm('Stop every kiosk tablet now? Guests in the middle of checking in lose what they entered.')) return; try { await op('kioskStopAll', {}); toast('Every kiosk was stopped.'); await kwLoad(); } catch (x) { toast(x.message, true); } return; }
});
document.addEventListener('change', e => { if (e.target && e.target.id === 'ki_photo') kiPhoto(e.target.files && e.target.files[0]); });
document.addEventListener('keydown', e => { if (kiOn() && e.key === 'Enter') { if (KI.step === 'find') kiFind(); else if ($('#ki_pin')) kiLeave(); } if (e.key === 'Escape' && KI.win && !kiOn()) kwClose(); });

/* ================= hooking in (nothing in app.js, card.js or phone.js is changed) ================= */
const kiPaint0 = paint;   // the page draws itself with paint(): while the kiosk runs it draws the guest screens only
paint = function (hk, nav) { if (kiOn()) return kiPaint(); kiPaint0(hk, nav); kiMenu(); };
const kiLogin0 = typeof showLogin === 'function' ? showLogin : null;
if (kiLogin0) showLogin = function () { if (kiOn()) { kiPaint(); return; } return kiLogin0.apply(this, arguments); };   // a signed-out desk must never put its sign-in page in front of a guest
const kiScan0 = window.hotelAndroidScan; window.hotelAndroidScan = (t, e) => { if (kiOn()) return kiScanGot(t, e); return kiScan0 && kiScan0(t, e); };
const kiRes0 = window.hotelCardResult; window.hotelCardResult = j => { if (kiOn()) return kiCardResult(j); return kiRes0 && kiRes0(j); };
const kiBack0 = window.hotelAndroidBack; window.hotelAndroidBack = () => { if (kiOn()) return true; return kiBack0 ? kiBack0() : false; };   // the Back button does nothing at the kiosk
function kiMenu() {   // adds "Kiosk check-ins" to the Manage menu (with the number waiting)
  if (!S || !S.me || ['hk', 'hks'].includes(S.me.role)) return;
  for (const m of document.querySelectorAll('.menus .menu')) { const b = m.querySelector('button'); if (b && b.textContent.trim() === 'Manage') { const d = m.querySelector('.drop'); if (d && !d.querySelector('[data-ki="open"]')) d.insertAdjacentHTML('afterbegin', `<a href="#" data-ki="open">Kiosk check-ins${KI.count ? ' (' + KI.count + ')' : ''}</a>`); } }
  const g = document.querySelector('.phgrid'); if (g && !g.querySelector('[data-ki="open"]')) g.insertAdjacentHTML('beforeend', `<button type="button" class="phtile" data-ki="open"><span class="phic">🧾</span><b>Kiosk check-ins</b><span class="phsub">${KI.count ? KI.count + ' waiting' : 'guest check-in tablet'}</span></button>`);   // the simple screens (the app) have tiles instead of menus
  kiCount();
}
let kiCountAt = 0;
async function kiCount() { if (Date.now() - kiCountAt < 25000 || kiOn()) return; kiCountAt = Date.now(); try { const i = await api('/kiosk/info'); const n = i.waiting || 0; if (n !== KI.count) { KI.count = n; document.querySelectorAll('.drop [data-ki="open"]').forEach(a => { a.textContent = 'Kiosk check-ins' + (n ? ' (' + n + ')' : ''); }); document.querySelectorAll('.phtile[data-ki="open"] .phsub').forEach(a => { a.textContent = n ? n + ' waiting' : 'guest check-in tablet'; }); } } catch (e) { /* no count */ } }
if (kiOn()) { const b = kiBridge(); if (b) { try { b.kioskMode(true, kiPin()); } catch (e) { /* fine */ } } }   // the app was restarted while the kiosk was running: keep the screen on and pinned again
