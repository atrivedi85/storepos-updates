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
    return `<div class="price"><div class="tot">${usd(o.total)}</div><div class="small">${o.nightCount ? o.nightCount + ' night' + (o.nightCount > 1 ? 's' : '') + ', ' : ''}taxes included${o.discount || o.promoOff ? ' · you save ' + usd((o.discount || 0) + (o.promoOff || 0)) : ''}</div>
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
  const m = new URLSearchParams(location.search).get('m'); if (m) manage(m); else searchForm();
})();
