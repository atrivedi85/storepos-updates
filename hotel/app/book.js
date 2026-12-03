// Hotel Desk: the public booking page (no sign-in). The page itself comes from the server (title, description, JSON-LD); this file adds the search, booking and "my booking" screens.
'use strict';
(function () {
  const info = JSON.parse(document.getElementById('hd-info').textContent), root = document.getElementById('app'), API = '/hotel/book/' + info.slug + '/api/';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = c => '$' + ((c || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const dlong = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const dshort = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  let st = { q: null, res: null, pick: null, t0: 0 };
  async function call(path, body) {
    const r = await fetch(API + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) { const e = new Error(j.error || 'Something went wrong. Please try again or call the hotel.'); e.status = r.status; throw e; }
    return j;
  }
  const qs = o => Object.entries(o).filter(([, v]) => v !== '' && v != null && v !== false).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v === true ? 1 : v)).join('&');
  const opts = (n, from, sel) => Array.from({ length: n }, (_, i) => i + from).map(v => `<option ${v === sel ? 'selected' : ''}>${v}</option>`).join('');

  function searchForm(msg) {
    const q = st.q || { arrive: addDays(info.today, 0), depart: addDays(info.today, 1), adults: 2, children: 0, rooms: 1, promo: '', agent: '', dayuse: false };
    root.innerHTML = `<section class="card"><h2>Choose your dates</h2><form id="sf" novalidate><div class="row2"><label>Arrive<input type="date" id="q_arrive" min="${esc(info.today)}" value="${esc(q.arrive)}" required></label><label id="l_depart">Leave<input type="date" id="q_depart" min="${esc(addDays(info.today, 1))}" value="${esc(q.depart)}" required></label></div>
      <div class="row3"><label>Adults<select id="q_adults">${opts(8, 1, +q.adults)}</select></label><label>Children<select id="q_children">${opts(7, 0, +q.children)}</select></label><label>Rooms<select id="q_rooms">${opts(info.maxRooms, 1, +q.rooms)}</select></label></div>
      <label>Promo code <span class="opt">(if you have one)</span><input id="q_promo" autocomplete="off" value="${esc(q.promo)}"></label>
      ${info.dayUse ? `<label class="chk"><input type="checkbox" id="q_dayuse" ${q.dayuse ? 'checked' : ''}> Day use only (${esc(info.dayUse.from)} to ${esc(info.dayUse.to)}, no overnight stay)</label>` : ''}
      <div class="err" id="sf_err" role="alert">${esc(msg || '')}</div><button class="btn" type="submit">Search rooms</button></form></section><div id="results"></div>`;
    const du = document.getElementById('q_dayuse'), dep = document.getElementById('l_depart');
    const sync = () => { if (du) dep.style.display = du.checked ? 'none' : ''; }; if (du) { du.addEventListener('change', sync); sync(); }
    document.getElementById('q_arrive').addEventListener('change', e => { const d = document.getElementById('q_depart'); if (e.target.value && d.value <= e.target.value) d.value = addDays(e.target.value, 1); d.min = addDays(e.target.value || info.today, 1); });
    document.getElementById('sf').addEventListener('submit', e => { e.preventDefault(); doSearch(); });
    if (st.res) showResults();
  }
  async function doSearch() {
    const g = id => document.getElementById(id), q = { arrive: g('q_arrive').value, depart: g('q_depart').value, adults: g('q_adults').value, children: g('q_children').value, rooms: g('q_rooms').value, promo: g('q_promo').value.trim(), agent: new URLSearchParams(location.search).get('agent') || '', dayuse: !!(g('q_dayuse') && g('q_dayuse').checked) };
    if (!q.arrive || (!q.dayuse && !q.depart)) return (g('sf_err').textContent = 'Pick your dates.');
    g('sf_err').textContent = ''; st.q = q; g('results').innerHTML = '<p class="busy">Looking…</p>';
    try { st.res = await call('search?' + qs(q)); showResults(); } catch (e) { g('results').innerHTML = ''; g('sf_err').textContent = e.message; }
  }
  function priceBlock(o, st0) {
    const nl = o.nights.length ? `<details><summary>Price for each night</summary><table>${o.nights.map(n => `<tr><td>${esc(dshort(n.date))}</td><td>${usd(n.rate + (info.showTaxInc ? (n.tax || 0) : 0))}</td></tr>`).join('')}</table></details>` : '';
    return `<div class="price"><div class="tot">${usd(o.total)}</div>${o.weekly ? '<div class="small wkTag"><b>Weekly rate</b></div>' : o.short ? '<div class="small wkTag"><b>' + (o.shortNights || '') + '-night price</b></div>' : ''}<div class="small">${o.nightCount ? o.nightCount + ' night' + (o.nightCount > 1 ? 's' : '') + ', ' : ''}taxes included${o.discount || o.promoOff ? ' · you save ' + usd((o.discount || 0) + (o.promoOff || 0)) : ''}</div>
      <div class="small">Room ${usd(o.room)}${(o.taxes || []).map(t => ` · ${esc(t.name)} ${usd(t.amount)}`).join('')}</div>${nl}</div>`;
  }
  function showResults() {
    const R = st.res, box = document.getElementById('results'); if (!box) return;
    const s = R.stay; let h = `<h2>${s.dayUse ? 'Day use on ' + esc(dlong(s.arrive)) : esc(dlong(s.arrive)) + ' to ' + esc(dlong(s.depart)) + ' (' + s.nights + ' night' + (s.nights > 1 ? 's' : '') + ')'}</h2>`;
    if (R.promoError) h += `<p class="err">${esc(R.promoError)}</p>`; if (R.agent) h += `<p class="small">Booking through ${esc(R.agent)}.</p>`;
    h += R.results.map(t => `<article class="room ${t.available ? '' : 'sold'}"><div class="ph">${t.photos.length ? t.photos.slice(0, 4).map((p, i) => `<img src="${esc(p)}" alt="${esc(t.name)} photo ${i + 1}" loading="lazy">`).join('') : ''}</div><div class="body"><h3>${esc(t.name)}</h3>${t.maxOcc ? `<p class="small">Sleeps ${t.maxOcc}</p>` : ''}${t.desc ? `<p>${esc(t.desc)}</p>` : ''}${t.amen.length ? `<ul class="amen">${t.amen.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
      ${t.options.map(o => `<div class="offer"><div><b>${esc(o.planName)}</b>${o.desc ? `<div class="small">${esc(o.desc)}</div>` : ''}<div class="small ${o.refundable ? 'good' : 'warn'}">${o.refundable ? 'Free cancellation until the policy time' : 'Not refundable'}</div>${o.ok && o.left && o.left <= 3 ? `<div class="small warn">Only ${o.left} left</div>` : ''}${o.ok ? '' : `<div class="small warn">${esc((o.reasons || ['Not available'])[0])}</div>`}</div>${o.ok ? priceBlock(o) + `<button class="btn" data-pick="${esc(t.type)}|${esc(o.plan)}">${info.mode === 'request' ? 'Request this room' : 'Book this room'}</button>` : ''}</div>`).join('')}</div></article>`).join('');
    box.innerHTML = h; box.scrollIntoView && box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function guestForm(msg) {
    const [type, plan] = st.pick.split('|'), t = st.res.results.find(x => x.type === type), o = t.options.find(x => x.plan === plan), s = st.res.stay; st.t0 = Date.now();
    root.innerHTML = `<p><a href="#" id="back">‹ Back to rooms</a></p><section class="card"><h2>${info.mode === 'request' ? 'Send your request' : 'Your details'}</h2><div class="sum"><b>${esc(t.name)}</b> · ${esc(o.planName)}<br>${s.dayUse ? esc(dlong(s.arrive)) + ' (day use)' : esc(dlong(s.arrive)) + ' to ' + esc(dlong(s.depart))} · ${s.adults} adult${s.adults > 1 ? 's' : ''}${s.children ? ', ' + s.children + ' child' + (s.children > 1 ? 'ren' : '') : ''}${s.rooms > 1 ? ', ' + s.rooms + ' rooms' : ''}${priceBlock(o)}</div>
    <form id="gf" novalidate autocomplete="on"><div class="row2"><label>First name<input id="g_first" autocomplete="given-name" required></label><label>Last name<input id="g_last" autocomplete="family-name" required></label></div><label>E-mail <span class="opt">(we send your confirmation here)</span><input id="g_email" type="email" autocomplete="email" inputmode="email" required></label><label>Phone<input id="g_phone" type="tel" autocomplete="tel" inputmode="tel" required></label>
    <label>Time you expect to arrive<select id="g_arr"><option value="">I am not sure</option>${(info.arrivals || []).map(a => `<option>${esc(a)}</option>`).join('')}</select></label><label>Anything we should know? <span class="opt">(optional)</span><textarea id="g_req" rows="3" maxlength="250"></textarea></label>
    <div class="hp" aria-hidden="true"><label>Leave this empty<input id="g_web" tabindex="-1" autocomplete="off"></label></div>
    <div class="pol"><b>Hotel policies</b>${info.policies.map(p => `<p>${esc(p)}</p>`).join('')}</div><label class="chk"><input type="checkbox" id="g_agree"> I have read and accept the hotel policies, including the cancellation and no-show rules.</label>
    <p class="small">You pay at the hotel. We do not ask for a card number.</p><div class="err" id="gf_err" role="alert">${esc(msg || '')}</div><button class="btn" type="submit" id="g_go">${info.mode === 'request' ? 'Send request' : 'Book now'}</button></form></section>`;
    document.getElementById('back').addEventListener('click', e => { e.preventDefault(); searchForm(); });
    document.getElementById('gf').addEventListener('submit', async e => {
      e.preventDefault(); const g = id => document.getElementById(id), er = g('gf_err'), btn = g('g_go'); er.textContent = '';
      const body = { type, plan, arrive: s.arrive, depart: s.depart, adults: s.adults, children: s.children, rooms: s.rooms, dayUse: !!s.dayUse, promo: st.q.promo, agent: st.q.agent, src: info.trackLinks ? (new URLSearchParams(location.search).get('src') || '') : '', agree: g('g_agree').checked, website: g('g_web').value, t0: st.t0, guest: { first: g('g_first').value.trim(), last: g('g_last').value.trim(), email: g('g_email').value.trim(), phone: g('g_phone').value.trim(), arrivalTime: g('g_arr').value, requests: g('g_req').value.trim() } };
      if (!body.agree) return (er.textContent = 'Please tick the box to accept the hotel policies.');
      btn.disabled = true; btn.textContent = 'One moment…';
      try { const r = await call('book', body); done(r, body.guest); } catch (x) { btn.disabled = false; btn.textContent = info.mode === 'request' ? 'Send request' : 'Book now'; er.textContent = x.message; }
    });
    window.scrollTo(0, 0);
  }
  function done(r, g) {
    window.scrollTo(0, 0);
    if (r.pending) { root.innerHTML = `<section class="card ok"><h2>Request sent</h2><p>Thank you, ${esc(g.first)}. ${esc(info.name)} will answer by e-mail at <b>${esc(g.email)}</b>. Your room is <b>not confirmed</b> until you hear from the hotel.</p><p class="small">Total if accepted: ${usd(r.total)} (pay at the hotel).</p></section>`; return; }
    root.innerHTML = `<section class="card ok"><h2>You are booked</h2><p>Thank you, ${esc(g.first)}. We sent a confirmation to <b>${esc(g.email)}</b>.</p><p class="conf">Confirmation number${r.confs.length > 1 ? 's' : ''}: <b>${esc(r.confs.join(', '))}</b></p><p>Total with tax: <b>${usd(r.total)}</b>. You pay at the hotel.</p><p><a class="btn alt" href="${esc('?m=' + r.token)}">View or cancel my booking</a></p></section>`;
  }
  async function manage(token, msg) {
    root.innerHTML = '<p class="busy">Loading your booking…</p>';
    try {
      const v = await call('manage?' + qs({ token })); const live = v.rows.filter(r => r.canCancel), fee = live.reduce((a, r) => a + r.fee, 0);
      root.innerHTML = `<section class="card"><h2>Your booking</h2>${msg ? `<p class="okmsg">${esc(msg)}</p>` : ''}${v.rows.map(r => `<div class="sum"><b>${esc(r.type)}</b> · ${esc(r.name)}<br>Confirmation ${esc(r.conf)} · ${r.dayUse ? esc(dlong(r.arrive)) + ' (day use)' : esc(dlong(r.arrive)) + ' to ' + esc(dlong(r.depart))}<br>Total ${usd(r.total)} · <b>${r.status === 'reserved' ? 'Confirmed' : r.status === 'cancelled' ? 'Cancelled' : esc(r.status)}</b></div>`).join('')}
        <div class="pol">${v.policies.map(p => `<p>${esc(p)}</p>`).join('')}</div>${live.length ? `<p>${fee ? `<b>If you cancel now, a fee of ${usd(fee)} plus tax applies</b>, to be paid at the hotel.` : v.nonRefundable ? '' : `You can cancel free until ${esc(v.freeUntil)}.`}</p><div class="err" id="mg_err" role="alert"></div><button class="btn danger" id="cxl">Cancel my booking</button>` : ''}</section>`;
      const c = document.getElementById('cxl'); if (c) c.addEventListener('click', async () => {
        if (!confirm(fee ? 'Cancel and pay the fee of ' + usd(fee) + ' plus tax?' : 'Cancel this booking?')) return;
        try { const r = await call('cancel', { token }); manage(token, 'Your booking is cancelled.' + (r.fee ? ' A fee of ' + usd(r.fee) + ' plus tax applies.' : ' There is no charge.')); } catch (e) { document.getElementById('mg_err').textContent = e.message; }
      });
    } catch (e) { root.innerHTML = `<section class="card"><h2>We could not find that booking</h2><p>${esc(e.message)}</p><p>Call ${esc(info.phone || 'the hotel')} for help.</p></section>`; }
  }
  document.addEventListener('click', e => { const p = e.target.closest('[data-pick]'); if (p) { st.pick = p.dataset.pick; guestForm(); } });
  /* ---------- online pre-check-in (the private link in the guest's e-mail: ?pc=<token>) ---------- */
  const IDW = 1400;   // the ID photo is made smaller on the phone before it is sent
  function fileToDataUrl(f) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('That picture could not be read.')); r.readAsDataURL(f); }); }
  async function shrink(f) {
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) throw new Error('Please choose a photo (JPEG, PNG or WebP).');
    const url = await fileToDataUrl(f), img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That picture could not be opened.')); i.src = url; });
    const k = Math.min(1, IDW / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.82, 0.7, 0.55, 0.4]) { const d = c.toDataURL('image/jpeg', q); if (d.length * 0.75 < 700 * 1024) return d; } throw new Error('That picture is too big. Try a smaller one.');
  }
  function sigPad(box) {
    const cv = box.querySelector('canvas'), ctx = cv.getContext('2d'); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111'; let down = false, last = null; const pad = { drawn: false, clear() { ctx.clearRect(0, 0, cv.width, cv.height); pad.drawn = false; box.classList.remove('has'); }, data: () => cv.toDataURL('image/png') };
    const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
    cv.addEventListener('pointerdown', e => { e.preventDefault(); down = true; last = pos(e); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } ctx.beginPath(); ctx.arc(last[0], last[1], 1.5, 0, 6.3); ctx.fill(); pad.drawn = true; box.classList.add('has'); });
    cv.addEventListener('pointermove', e => { if (!down) return; e.preventDefault(); const p = pos(e); ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p; });
    const up = () => { down = false; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('pointerleave', up);
    box.querySelector('[data-sigclear]').addEventListener('click', e => { e.preventDefault(); pad.clear(); }); return pad;
  }
  function pcClosed(msg, title) { root.innerHTML = `<section class="card"><h2>${esc(title || 'Check-in link')}</h2><p>${esc(msg)}</p><p>Call ${esc(info.phone || 'the hotel')} and we will help you.</p></section>`; }
  async function precheck(token, v0) {
    document.title = 'Check in online · ' + info.name; const rb = document.createElement('meta'); rb.name = 'robots'; rb.content = 'noindex'; document.head.appendChild(rb);
    document.getElementById('more').hidden = true;
    root.innerHTML = '<p class="busy">Loading your reservation…</p>'; let v = v0;
    try { v = v || await call('pcview?' + qs({ token })); } catch (e) { return pcClosed(e.message, e.status === 410 ? 'This link is closed' : e.status === 425 ? 'Not open yet' : 'We could not open that link'); }
    const sel = (id, list, cur) => `<select id="${id}"><option value="">I am not sure</option>${list.map(a => `<option ${a === cur ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>`;
    const idHelp = { keep: 'The hotel keeps it with your reservation.', discard: 'The hotel removes it when you check out.', days: 'The hotel removes it some days after you leave.' }[v.idKeep] || '';
    root.innerHTML = `<section class="card pc"><h2>Check in online</h2>${v.welcome ? `<p>${esc(v.welcome)}</p>` : ''}<div class="sum"><b>${esc(v.typeName)}</b> · confirmation ${esc(v.conf)}<br>${esc(dlong(v.arrive))} to ${esc(dlong(v.depart))} (${v.nights} night${v.nights > 1 ? 's' : ''})</div>${v.done ? `<p class="okmsg">You already sent your details. You can change anything below and send them again.</p>` : '<p class="small">It takes about 2 minutes. You pay at the hotel: we never ask for a card number here.</p>'}
    <form id="pcf" novalidate autocomplete="on"><h3 class="grp">Your details</h3>
      <div class="row2"><label>First name<input id="p_first" autocomplete="given-name" value="${esc(v.first)}" required></label><label>Last name<input id="p_last" autocomplete="family-name" value="${esc(v.last)}" required></label></div>
      <label>Mobile phone<input id="p_phone" type="tel" inputmode="tel" autocomplete="tel" value="${esc(v.phone)}" required></label><label>E-mail<input id="p_email" type="email" inputmode="email" autocomplete="email" value="${esc(v.email)}" required></label>
      ${v.askAddress ? `<h3 class="grp">Home address</h3><label>Street<input id="p_addr1" autocomplete="address-line1" value="${esc(v.addr1)}"></label><div class="row2"><label>City<input id="p_city" autocomplete="address-level2" value="${esc(v.city)}"></label><label>State<input id="p_state" autocomplete="address-level1" value="${esc(v.state)}"></label></div><div class="row2"><label>Postal code<input id="p_zip" autocomplete="postal-code" value="${esc(v.zip)}"></label><label>Country<input id="p_country" autocomplete="country-name" value="${esc(v.country)}"></label></div>` : ''}
      <h3 class="grp">Your arrival</h3><label>About what time will you arrive?${sel('p_eta', v.arrivals.filter(Boolean), v.eta)}</label>${v.askVehicle ? `<label>Vehicle and license plate <span class="opt">(optional)</span><input id="p_vehicle" maxlength="40" autocomplete="off" value="${esc(v.vehicle)}" placeholder="Blue Honda, KY ABC123"></label>` : ''}
      <div class="row2"><label>Adults<select id="p_adults">${opts(Math.max(8, v.adults), 1, v.adults)}</select></label><label>Children<select id="p_children">${opts(7, 0, v.children)}</select></label></div>${v.maxOcc ? `<p class="small">This room sleeps ${v.maxOcc}.</p>` : ''}
      <label>Anything we should know? <span class="opt">(optional)</span><textarea id="p_req" rows="3" maxlength="250">${esc(v.requests)}</textarea></label>
      ${v.askId !== 'off' ? `<h3 class="grp">Photo of your ID ${v.askId === 'required' ? '' : '<span class="opt">(optional)</span>'}</h3><p class="small">A driver license or passport. ${esc(idHelp)}</p><div id="p_idbox" class="idbox">${v.done && v.done.id ? '<p class="okmsg">A photo is already on file. Choose another only to replace it.</p>' : ''}<label class="filebtn">Take or choose a photo<input id="p_id" type="file" accept="image/*" capture="environment"></label><img id="p_idimg" alt="Your ID photo" hidden><button type="button" class="btn alt" id="p_idrm" hidden>Remove this photo</button></div>` : ''}
      ${v.askSig ? `<h3 class="grp">Sign the registration card</h3><p class="small">Draw your signature with your finger.${v.done && v.done.sig ? ' A signature is already on file; sign again only to replace it.' : ''}</p><div class="sigbox" id="p_sig"><canvas width="600" height="220" aria-label="Signature box"></canvas><span class="sigph">Sign here</span><button type="button" class="sigclear" data-sigclear>Clear</button></div>` : ''}
      <h3 class="grp">Hotel policies</h3><div class="pol">${v.policies.map(p => `<p>${esc(p)}</p>`).join('')}</div><label class="chk"><input type="checkbox" id="p_agree"> I have read and accept the hotel policies.</label>
      <div class="hp" aria-hidden="true"><label>Leave this empty<input id="p_web" tabindex="-1" autocomplete="off"></label></div>
      <div class="err" id="pc_err" role="alert"></div><button class="btn" type="submit" id="pc_go">${v.done ? 'Send my details again' : 'Send my details'}</button></form></section>`;
    const g = id => document.getElementById(id), pad = v.askSig ? sigPad(g('p_sig')) : null; let idData = '';
    if (g('p_id')) { g('p_id').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; g('pc_err').textContent = ''; try { idData = await shrink(f); g('p_idimg').src = idData; g('p_idimg').hidden = false; g('p_idrm').hidden = false; } catch (x) { g('pc_err').textContent = x.message; e.target.value = ''; } }); g('p_idrm').addEventListener('click', () => { idData = ''; g('p_idimg').hidden = true; g('p_idrm').hidden = true; g('p_id').value = ''; }); }
    g('pcf').addEventListener('submit', async e => {
      e.preventDefault(); const er = g('pc_err'), btn = g('pc_go'); er.textContent = '';
      if (!g('p_agree').checked) return (er.textContent = 'Please tick the box to accept the hotel policies.'); if (v.askSig && !pad.drawn && !(v.done && v.done.sig)) return (er.textContent = 'Please sign in the box.'); if (v.askId === 'required' && !idData && !(v.done && v.done.id)) return (er.textContent = 'Please add a photo of your ID.');
      const val = id => g(id) ? g(id).value.trim() : '';
      const body = { token, agree: true, website: val('p_web'), guest: { first: val('p_first'), last: val('p_last'), phone: val('p_phone'), email: val('p_email'), addr1: val('p_addr1'), city: val('p_city'), state: val('p_state'), zip: val('p_zip'), country: val('p_country') }, arrivalTime: val('p_eta'), vehicle: val('p_vehicle'), adults: val('p_adults'), children: val('p_children'), requests: val('p_req'), idPhoto: idData || undefined, signature: pad && pad.drawn ? pad.data() : undefined };
      btn.disabled = true; btn.textContent = 'One moment…';
      try { const r = await call('pcsave', body); window.scrollTo(0, 0); root.innerHTML = `<section class="card ok"><h2>You are pre-checked in</h2><p>Thank you, ${esc(body.guest.first)}. ${esc(info.name)} has your details${body.guest.email ? ' and we sent a note to <b>' + esc(body.guest.email) + '</b>' : ''}.</p><p class="conf">Confirmation: <b>${esc(r.conf)}</b></p><p>Arrival: ${esc(dlong(r.arrive))}. Check-in is from ${esc(info.checkin)}. When you arrive, tell the front desk your name and your registration will be ready.</p><p class="small">Need to change something? Open the same link again until you arrive.</p><p><button class="btn alt" id="pc_again" type="button">Change my details</button></p></section>`; g('pc_again').addEventListener('click', () => precheck(token)); }
      catch (x) { btn.disabled = false; btn.textContent = v.done ? 'Send my details again' : 'Send my details'; er.textContent = x.message; }
    });
  }
  const sp = new URLSearchParams(location.search), pcTok = sp.get('pc'), m = sp.get('m'); if (pcTok) precheck(pcTok); else if (m) manage(m); else searchForm();
})();
