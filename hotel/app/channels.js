// Hotel Desk: the frame of the OTA page (top menu "OTA", also Manage > Channels) and its older tabs. ota.js adds the rest. Loaded after app.js, so it shares its helpers: S, op, api, run, esc, money, toast, $, addDays, dshort.
// Tabs: Rates and availability (grid + bulk editor), Channels (Expedia, Booking.com, Agoda), Calendar links (iCal), Channel bookings, Booking requests, Online booking (settings).
// Every button here uses data-ca="..." (not data-act) so the main screen's click handler never sees it.
'use strict';
const CHN = { tab: 'rooms', from: '', days: 14, sell: null, ari: null, feeds: null, bk: null, req: null, log: null, chx: null, open: '', msg: '', web: null, reqFilter: 'pending' };
const CH_TABS = [['ari', 'Prices'], ['rules', 'Rules'], ['chan', 'Channels'], ['feeds', 'Calendar links'], ['cb', 'Channel bookings'], ['req', 'Booking requests'], ['web', 'Hotel website'], ['chx', 'Booking sites (Channex)']];
const cm = v => v === '' || v == null ? '' : (Math.round(toCents(v)) / 100).toFixed(2);   // dollars text -> normalised dollars text
const dol = c => c ? (c / 100).toFixed(2) : '';
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// The "Online sales" page (ota.js draws "Rooms to sell" and "OTA"; website.js draws "Hotel website"). The older tabs sit under "Bookings" and "Connections".
const CH_GROUPS = [['Rooms to sell', ['rooms']], ['OTA', ['ari', 'rules']], ['Hotel website', ['web']], ['Bookings', ['cb', 'req']], ['Connections', ['chan', 'feeds', 'chx']]];
const chTabBtn = (id, label, on) => `<button type="button" data-ca="tab" data-tab="${id}" class="${on ? 'on' : ''}">${label}</button>`;
const chReqN = () => CHN.sell && CHN.sell.requests ? ' (' + CHN.sell.requests + ')' : '';
function vChannels() {
  setTimeout(chLoad, 0);
  const g = CH_GROUPS.find(x => x[1].includes(CHN.tab)) || CH_GROUPS[0];
  return `<div class="otahead"><h1>Online sales</h1><div id="otaStopBox"></div></div><div class="chtabs segc" role="group">${CH_GROUPS.map(x => chTabBtn(x[1].includes(CHN.tab) ? CHN.tab : x[1][0], x[0] + (x[0] === 'Bookings' ? chReqN() : ''), x === g)).join('')}</div>
  <p class="hint">Choose what each place sells: the OTAs (Booking.com, Expedia and others), your hotel website, and walk-ins at your front desk.</p><div id="otaNote"></div>
  ${g[1].length > 1 ? `<div class="chtabs segc sub" role="group">${g[1].map(id => chTabBtn(id, CH_TABS.find(t => t[0] === id)[1] + (id === 'req' ? chReqN() : ''), CHN.tab === id)).join('')}</div>` : ''}<div id="chBox"><div class="empty">Loading…</div></div>`;
}

async function chLoad() {
  const box = $('#chBox'); if (!box) return;
  const seq = CHN.seq = (CHN.seq || 0) + 1;   // only the newest load may draw (an older, slower one must not overwrite it)
  await run(async () => {
    const T = CHN.tab; CHN.sell = await api('/sell'); CHN.ota = await api('/ota');
    if (T === 'ari') { CHN.from = CHN.from || S.config.bdate; CHN.ari = await api('/ari?from=' + CHN.from + (CHN.old ? '&days=' + CHN.days : '&days=7&list=' + encodeURIComponent(CHN.list || CHN.ota.list))); }
    if (T === 'rules') CHN.ari = await api('/ari?from=' + S.config.bdate + '&days=60');
    if (T === 'chx') CHN.chx = (await op('chxStatus', {})).channex;
    if (T === 'feeds') CHN.feeds = await api('/feeds');
    if (T === 'cb') CHN.bk = await api('/chbookings');
    if (T === 'req') CHN.req = await api('/breqs?status=' + CHN.reqFilter);
    if (T === 'chan' && CHN.open) CHN.log = await api('/chlog?channel=' + CHN.open);
    if (T === 'web') { if (typeof webTabStart === 'function') await webTabStart(); else if (!CHN.web) chWebStart(); }
    if (seq !== CHN.seq || T !== CHN.tab) return; otaTop(); otaDraw();
  });
}
function otaDraw() { const b = $('#chBox'); if (b) b.innerHTML = CHN.msg + chBody(); CHN.msg = ''; }
const chReload = async () => { const b = $('#chBox'); if (b) await chLoad(); };

function chBody() {
  switch (CHN.tab) { case 'rooms': return otaRooms(); case 'rules': return otaRules(); case 'ari': return otaRates(); case 'chan': return chChan(); case 'feeds': return chFeeds(); case 'cb': return chCb(); case 'req': return chReq(); case 'web': return typeof webTab === 'function' ? webTab() : chWeb(); case 'chx': return chChx(); }
  return '';
}

/* ---------- rates and availability ---------- */
function chAri() {
  const G = CHN.ari, chans = [['web', 'Website']].concat((CHN.sell.channels || []).map(c => [c.id, c.name]));
  const cell = r => `<td class="${r.stop ? 'cstop' : r.avail <= 0 ? 'czero' : ''}" title="${esc(r.d)}"><b>${r.avail}</b><br><span class="hint">${money(r.rate)}${r.typed ? '*' : ''}</span>${r.minstay ? '<br><span class="hint">min ' + r.minstay + '</span>' : ''}${r.cta ? '<br><span class="hint">no arrivals</span>' : ''}${r.ctd ? '<br><span class="hint">no departures</span>' : ''}${r.stop ? '<br><span class="hint">stopped</span>' : ''}${Object.keys(r.allot).length ? '<br><span class="hint">cap ' + Object.entries(r.allot).map(([k, v]) => esc(k) + ' ' + v).join(', ') + '</span>' : ''}</td>`;
  const head = G.types[0].rows.map(r => `<th>${esc(dshort(r.d).replace(/\/\d+$/, ''))}<br><span class="hint">${WEEK[(new Date(r.d + 'T00:00:00Z').getUTCDay() + 6) % 7]}</span></th>`).join('');
  return `<p class="hint">Each box shows rooms you can still sell, the price, and any rule (minimum stay, no arrivals, stopped). A * means a price typed for that night. Rooms left are worked out from your rooms, bookings and blocks.</p>
  <div class="bar"><button class="btn" data-ca="gridMove" data-d="-14">‹ Earlier</button> <button class="btn" data-ca="gridMove" data-d="0">Today</button> <button class="btn" data-ca="gridMove" data-d="14">Later ›</button> <button class="btn blue" data-ca="bulkOpen">Change rates and rules…</button></div>
  <div class="wrap"><table class="arit"><tr><th>Room type</th>${head}</tr>${G.types.map(t => `<tr><th>${esc(t.name)}<br><span class="hint">${t.total} rooms${t.overbook ? ', can overbook ' + t.overbook : ''}</span></th>${t.rows.map(cell).join('')}</tr>`).join('')}</table></div>
  <div id="bulkHost"></div><template id="chansList">${chans.map(c => `<option value="${esc(c[0])}">${esc(c[1])}</option>`).join('')}</template>`;
}
function chBulk() {
  const G = CHN.ari, t0 = CHN.from || S.config.bdate, chans = [['web', 'Website']].concat((CHN.sell.channels || []).map(c => [c.id, c.name]));
  const tri = (id, label) => `<label class="c4">${label}<select id="bk_${id}"><option value="keep">Leave as is</option><option value="1">Turn on</option><option value="0">Turn off</option><option value="clear">Clear</option></select></label>`;
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle">Change rates and rules</div><p class="hint">Pick the dates, the days of the week and the room types, then what to change. Anything left as "Leave as is" stays the way it is.</p><div class="grid">
    <label class="c6">First date<input type="date" id="bk_from" value="${t0}"></label><label class="c6">Last date<input type="date" id="bk_to" value="${addDays(t0, 13)}"></label>
    <div class="c12"><b>Days of the week</b> <span class="hint">(none ticked means every day)</span><br>${WEEK.map((d, i) => `<label class="inl"><input type="checkbox" class="bk_day" value="${i}"> ${d}</label>`).join(' ')}</div>
    <div class="c12"><b>Room types</b><br>${G.types.map(t => `<label class="inl"><input type="checkbox" class="bk_type" value="${esc(t.code)}" checked> ${esc(t.name)}</label>`).join(' ')}</div>
    <label class="c4">Price<select id="bk_rmode"><option value="keep">Leave as is</option><option value="set">Set price to</option><option value="pct">Change by percent</option><option value="amt">Change by dollars</option><option value="clear">Back to the normal price</option></select></label><label class="c4">Amount<input id="bk_rval" placeholder="e.g. 99.00 or 10"></label>
    <label class="c4">Rate<select id="bk_plan">${(CHN.ari.plans || []).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>
    <label class="c4">Shortest stay (nights)<input id="bk_min" type="number" min="0" placeholder="leave blank"></label><label class="c4">Longest stay (nights)<input id="bk_max" type="number" min="0" placeholder="leave blank"></label><span class="c4"></span>
    ${tri('cta', 'No arrivals on that day')}${tri('ctd', 'No departures on that day')}${tri('stop', 'Stop selling online')}
    <label class="c6">Limit rooms for<select id="bk_ach"><option value="">(no limit change)</option>${chans.map(c => `<option value="${esc(c[0])}">${esc(c[1])}</option>`).join('')}</select></label><label class="c6">Most rooms to show them<input id="bk_acap" placeholder="a number, or the word clear"></label>
    </div><div id="bk_err" class="err"></div><div class="mfoot"><button class="btn" data-ca="close">Cancel</button><button class="btn blue" data-ca="bulkSave">Save</button></div></div></div>`;
}
async function chBulkSave() {
  const v = id => $('#bk_' + id).value, set = {}, a = { from: v('from'), to: v('to'), plan: v('plan'), types: [...document.querySelectorAll('.bk_type:checked')].map(x => x.value), days: [...document.querySelectorAll('.bk_day:checked')].map(x => (+x.value + 1) % 7) };   // the server counts Sunday = 0 (Dec 8: names were sent, so the day filter was ignored and every day changed)
  const rm = v('rmode'); if (rm !== 'keep') set.rate = { mode: rm, value: rm === 'set' || rm === 'amt' ? toCents(v('rval')) : Number(v('rval')) };
  if (rm !== 'keep' && rm !== 'clear' && !(set.rate.value === set.rate.value)) return ($('#bk_err').textContent = 'Type the amount.');
  for (const k of ['min', 'max']) if (v(k) !== '') set[k + 'stay'] = Math.round(Number(v(k)));
  for (const k of ['cta', 'ctd', 'stop']) { const x = v(k); if (x !== 'keep') set[k] = x === 'clear' ? 'clear' : x === '1'; }
  if (Object.keys(set).length) a.set = set; if (v('ach')) a.allot = { channel: v('ach'), cap: /^clear$/i.test(v('acap').trim()) ? 'clear' : Number(v('acap')) };
  try { const r = await op('ariBulk', a); $('#modal').innerHTML = ''; toast('Saved (' + r.changed + ' days changed).'); chReload(); } catch (e) { $('#bk_err').textContent = e.message; }
}

/* ---------- Booking sites through Channex (the master switches it; owners and managers only look) ---------- */
function chChx() {
  const x = CHN.chx; if (!x) return '<p class="hint">Loading...</p>'; const m = x.canSwitch, when = t => t ? stamp(t) : 'never';
  if (!x.configured) return `<div class="card"><h2>Booking sites through Channex</h2><p><b>Channex is not set up yet.</b></p><p class="hint">${m ? 'Add the Channex key in GitHub, then this page lets you switch it on for this hotel.' : 'Your provider manages this connection.'}</p></div>`;
  const rows = x.rows.map(r => `<tr><td>${esc(r.name)} <span class="hint">(${esc(r.type)})</span></td><td>${r.rooms}</td><td>${r.ok ? 'Connected' : '<b class="err">missing</b>'}</td><td class="hint">${esc(r.roomTypeId ? r.roomTypeId.slice(0, 8) : '')}</td></tr>`).join('') + x.gone.map(r => `<tr><td>${esc(r.type)}</td><td></td><td class="hint">no longer in Hotel Desk</td><td class="hint">${esc((r.roomTypeId || '').slice(0, 8))}</td></tr>`).join('');
  return `<div class="card chxbox"><h2>Booking sites through Channex</h2>
    <p><span class="badge ${x.on ? 'g' : ''}">${x.on ? 'ON for this hotel' : 'OFF for this hotel'}</span> <span class="badge">${x.staging ? 'Test server (staging)' : 'Live server'}</span>${x.propertyId ? ' <span class="hint">Channex property: ' + esc(x.propertyId) + '</span>' : ''}</p>
    ${m ? `<div class="bar"><label class="sw"><input type="checkbox" data-ca="chxOn" ${x.on ? 'checked' : ''}> Send rooms and prices to Channex and take its bookings</label></div>
      <div class="bar"><label class="sw"><input type="checkbox" data-ca="chxMsg" ${x.msgOn ? 'checked' : ''} ${x.on ? '' : 'disabled'}> Guest messages (extra $7 a month)</label></div>` : `<p class="hint">Your provider manages this connection.</p>`}
    ${x.on ? `<div class="grid"><div class="c6"><b>Last send</b><div>${when(x.lastPush)}</div></div><div class="c6"><b>Last booking</b><div>${when(x.lastBooking)}</div></div><div class="c6"><b>Changes waiting</b><div>${x.pending}</div></div><div class="c6"><b>Last error</b><div ${x.lastError ? 'class="err"' : ''}>${x.lastError ? esc(x.lastError) : 'none'}</div></div></div>
      <h3>Rooms and rates</h3><div class="wrap"><table><tr><th>Room type</th><th>Rooms</th><th>At Channex</th><th>Id</th></tr>${rows}</table></div>${x.unmapped ? '<p class="err">Some room types are missing at Channex. Press Sync now.</p>' : ''}` : ''}
    ${m && x.on ? `<div class="bar"><button class="btn blue" data-ca="chxSync">Sync now</button> <button class="btn" data-ca="chxFull">Full sync</button> <label>Price markup % <input id="chx_mk" size="4" value="${esc(x.markup)}"></label> <button class="btn" data-ca="chxMk">Save</button></div>
      <div class="bar"><label>Recover bookings since <input id="chx_since" type="date" value="${esc(addDays(S.config.bdate, -7))}"></label> <button class="btn" data-ca="chxRecover">Recover bookings</button></div><div id="chxOut" class="hint"></div>` : ''}
    <h3>How to connect your booking sites</h3><ol class="hint"><li>In the Channex dashboard, connect Booking.com and Expedia to this property.</li><li>Map each Channex room and rate to the Hotel Desk rate plans listed above.</li><li>In the Booking.com extranet and in Expedia Partner Central, pick Channex as your connectivity provider.</li></ol></div>`;
}

/* ---------- channels ---------- */
function chChan() {
  const types = S.config.types, plans = (S.config.selling || {}).plans || [];
  return `<p class="hint">Expedia, Booking.com and Agoda each need their own approval before Hotel Desk may send them anything. Until then you can fill in the details, see exactly what would be sent (Preview), and test a sample booking. <b>Nothing is sent to any of them yet.</b></p>` +
    CHN.sell.channels.map(c => {
      const open = CHN.open === c.id, m = c.map || { rooms: [], plans: [] };
      const head = `<div class="card chcard"><div class="chhead"><div><b>${esc(c.name)}</b> <span class="badge ${c.status === 'on' ? 'g' : ''}">${esc(c.status)}</span><div class="hint">${c.pending} changes waiting${c.lastSync ? ' · last sent ' + stamp(c.lastSync) : ''}${c.lastError ? ' · ' + esc(c.lastError) : ''}</div></div><button class="btn" data-ca="chOpen" data-id="${c.id}">${open ? 'Close' : 'Set up'}</button></div>`;
      if (!open) return head + '</div>';
      return head + `<p class="hint">Real sending is turned off: needs connectivity partner approval from ${esc(c.name)}.</p><div class="grid">
        ${c.fields.map(f => `<label class="c6">${esc(f.label)}${f.secret ? ' <span class="hint">' + (f.has ? '(saved, hidden)' : '(not saved)') + '</span>' : ''}<input id="cf_${f.key}" ${f.secret ? 'type="password" autocomplete="new-password" placeholder="' + (f.has ? 'leave empty to keep the saved one' : '') + '"' : `value="${esc((c.ids || {})[f.key] || '')}"`}></label>`).join('')}
        <label class="c3">Their price markup %<input id="cf_markup" value="${esc(c.markup)}"></label><label class="c3">Their commission %<input id="cf_comm" value="${esc(c.commissionPct)}"></label><label class="c3">Currency<input id="cf_cur" maxlength="3" value="${esc(c.currency)}"></label>
        <div class="c12"><b>Match your rooms to theirs</b><div class="hint">${esc(c.roomIdLabel || 'Room ID')} for each room type you sell there (leave blank for a type you do not sell there):</div>${types.map(t => `<label class="inl">${esc(t.name)} <input class="cmap_room" data-type="${esc(t.code)}" size="12" value="${esc((m.rooms.find(x => x.type === t.code) || {}).room || '')}"></label>`).join(' ')}</div>
        <div class="c12"><div class="hint">${esc(c.rateIdLabel || 'Rate ID')} for each of your rates:</div>${plans.map(p => `<label class="inl">${esc(p.name)} <input class="cmap_plan" data-plan="${esc(p.id)}" size="12" value="${esc((m.plans.find(x => x.plan === p.id) || {}).rate || '')}"></label>`).join(' ')}</div></div>
        <div class="err" id="cf_err"></div><div class="bar"><button class="btn blue" data-ca="chSave" data-id="${c.id}">Save</button> <button class="btn" data-ca="chPreview" data-id="${c.id}">Preview what would be sent</button> <button class="btn" data-ca="chSync" data-id="${c.id}">Sync now</button> <button class="btn" data-ca="chTest" data-id="${c.id}">Test a sample booking…</button> <label class="inl"><input type="checkbox" id="cf_on" ${c.enabled ? 'checked' : ''}> Turn this channel on</label></div>
        <div id="chOut"></div><h3>What happened lately</h3>${CHN.log && CHN.log.rows.length ? `<div class="wrap"><table><tr><th>When</th><th>What</th><th>Result</th></tr>${CHN.log.rows.map(r => `<tr><td>${stamp(r.at)}</td><td>${esc(r.kind)}: ${esc(r.msg)}</td><td>${r.ok ? 'OK' : 'Not done'}</td></tr>`).join('')}</table></div>` : '<p class="hint">Nothing yet.</p>'}</div>`;
    }).join('');
}
async function chChanSave(id) {
  const c = CHN.sell.channels.find(x => x.id === id), ids = {}, secrets = {}; for (const f of c.fields) { const v = $('#cf_' + f.key).value.trim(); if (f.secret) { if (v) secrets[f.key] = v; } else ids[f.key] = v; }
  const rooms = [...document.querySelectorAll('.cmap_room')].filter(x => x.value.trim()).map(x => ({ type: x.dataset.type, room: x.value.trim() })), plansM = [...document.querySelectorAll('.cmap_plan')].filter(x => x.value.trim()).map(x => ({ plan: x.dataset.plan, rate: x.value.trim() }));
  const a = { id, ids, secrets, map: { rooms, plans: plansM }, markup: Number($('#cf_markup').value || 0), commissionPct: Number($('#cf_comm').value || 0), currency: $('#cf_cur').value, enabled: $('#cf_on').checked };
  try { await op('chSave', a); CHN.msg = '<div class="note ok">Saved.</div>'; await chLoad(); } catch (e) { $('#cf_err').textContent = e.message; }
}
const chShow = h => { const o = $('#chOut'); if (o) o.innerHTML = h; };
async function chPreview(id) {
  try { const r = await op('chPreview', { id }); chShow(`<div class="card"><b>${esc(r.note || 'Preview')}</b><p class="hint">${r.changes || 0} changes in ${r.ranges || 0} date ranges. Nothing was sent.</p>${(r.messages || []).map(m => `<details><summary>${esc(m.kind)} · ${esc(m.method)} ${esc(m.url)}</summary><pre class="xml">${esc(m.body)}</pre></details>`).join('') || '<p class="hint">Nothing is waiting to be sent.</p>'}</div>`); } catch (e) { chShow(`<div class="err">${esc(e.message)}</div>`); }
}
async function chSync(id) { try { const r = await op('chSync', { id }); chShow(`<div class="note">${esc((r.push && r.push.reason) || 'Done.')}</div>`); await chReloadLog(id); } catch (e) { chShow(`<div class="err">${esc(e.message)}</div>`); } }
async function chReloadLog(id) { try { CHN.log = await api('/chlog?channel=' + id); } catch (e) { /* ignore */ } }
function chTestBox(id) {
  $('#modal').innerHTML = `<div class="mback"><div class="mbox wide"><div class="mtitle">Test a sample booking</div><p class="hint">Paste a sample booking message from the channel. Hotel Desk reads it and shows what it understood. It does <b>not</b> make a booking.</p><textarea id="tst_text" rows="12" style="width:100%;font-family:monospace"></textarea><div id="tst_out"></div><div class="mfoot"><button class="btn" data-ca="close">Close</button><button class="btn blue" data-ca="chTestGo" data-id="${id}">Read it</button></div></div></div>`;
}
async function chTestGo(id) {
  try { const r = await op('chParse', { id, text: $('#tst_text').value }); $('#tst_out').innerHTML = r.reservations.length ? `<div class="wrap"><table><tr><th>Number</th><th>Status</th><th>Guest</th><th>Stay</th><th>Room</th><th>Total</th><th>Commission</th><th>Card</th></tr>${r.reservations.map(x => `<tr><td>${esc(x.otaId)}</td><td>${esc(x.status)}</td><td>${esc((x.guest || {}).first)} ${esc((x.guest || {}).last)}</td><td>${esc(x.arrive)} to ${esc(x.depart)}</td><td>${esc(x.chRoom)}${x.mapped ? '' : ' <b>(not matched)</b>'}</td><td>${money(x.total)}</td><td>${x.commission ? money(x.commission.amount) : ''}</td><td>${x.vcc ? esc(x.vcc.type) + ' ····' + esc(x.vcc.last4) : ''}</td></tr>`).join('')}</table></div>` : '<p class="hint">No bookings found in that message.</p>'; } catch (e) { $('#tst_out').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
}

/* ---------- calendar links (iCal) ---------- */
function chFeeds() {
  const F = CHN.feeds, base = location.origin + '/hotel/ical/' + F.hotelId + '/', k = F.conflicts;
  return `<p class="hint">A small extra for calendars that only speak "iCal". <b>Send:</b> copy a link into the other site, and it will see the nights you cannot sell (no guest names). <b>Receive:</b> add a link from another site and its booked nights block those rooms here. Anyone with a link can see the dates, so keep them private.</p>
  ${k.holds.length + k.over.length ? `<div class="card warn"><b>Double bookings to look at</b>${k.over.map(o => `<div>${esc(o.type)} on ${esc(o.date)}: ${o.sold} booked, ${o.cap} rooms.</div>`).join('')}${k.holds.map(h => `<div>${esc(h.feed)}: ${esc(h.start)} to ${esc(h.end)} overlaps a booking.</div>`).join('')}</div>` : ''}
  <h2>Links to give to other sites</h2><div class="wrap"><table><tr><th>For</th><th>Link</th><th></th></tr>${F.links.map(l => `<tr><td>${esc(l.name)}</td><td><input readonly size="46" value="${esc(base + l.token + '.ics')}" onfocus="this.select()"></td><td><button class="btn sm" data-ca="icalNew" data-kind="${l.kind}" data-key="${esc(l.key)}">Make a new link</button></td></tr>`).join('')}</table></div>
  <h2>Calendars we read</h2>${F.feeds.length ? `<div class="wrap"><table><tr><th>Name</th><th>Blocks</th><th>Last read</th><th>Nights held</th><th></th></tr>${F.feeds.map(f => `<tr><td>${esc(f.name)}${f.active ? '' : ' (off)'}</td><td>${f.scope === 'room' ? 'Room ' + esc(f.room) : esc(f.type)}</td><td>${f.lastOk ? stamp(f.lastOk) : 'never'}${f.lastError ? '<br><span class="err">' + esc(f.lastError) + '</span>' : ''}</td><td>${f.holds}</td><td><button class="btn sm" data-ca="feedSync" data-id="${f.id}">Read now</button> <button class="btn sm red" data-ca="feedDelete" data-id="${f.id}">Remove</button></td></tr>`).join('')}</table></div>` : '<p class="hint">None yet.</p>'}
  <div class="card"><div class="grid"><label class="c4">Name<input id="fd_name" placeholder="e.g. Room 12 on the other site"></label><label class="c4">Blocks<select id="fd_scope"><option value="type">A room type</option><option value="room">One room</option></select></label>
  <label class="c4">Which<select id="fd_key">${F.types.map(t => `<option value="type:${esc(t.code)}">${esc(t.name)}</option>`).join('')}${F.rooms.map(r => `<option value="room:${esc(r.no)}">Room ${esc(r.no)}</option>`).join('')}</select></label><label class="c12">Calendar link (https://…)<input id="fd_url"></label></div><div class="err" id="fd_err"></div><button class="btn blue" data-ca="feedAdd">Add calendar</button></div>`;
}

/* ---------- channel bookings and commissions ---------- */
function chCb() {
  const R = CHN.bk;
  return `<p class="hint">Bookings that came from your website, Expedia, Booking.com, Agoda or a travel agent, from ${esc(dshort(R.from))} to ${esc(dshort(R.to))}.</p>
  <div class="wrap"><table><tr><th>From</th><th>Bookings</th><th>Room charges</th><th>Commission owed</th></tr>${R.by.map(b => `<tr><td>${esc(b.source)}</td><td>${b.count}</td><td>${money(b.total)}</td><td>${money(b.commission)}</td></tr>`).join('') || '<tr><td colspan="4" class="hint">Nothing yet.</td></tr>'}</table></div>
  <div class="wrap"><table><tr><th>Conf.</th><th>Guest</th><th>Stay</th><th>From</th><th>Their number</th><th>Status</th><th>Room charges</th><th>Commission</th></tr>${R.rows.map(r => `<tr><td>${esc(r.conf)}</td><td>${esc(r.name)}</td><td>${esc(dshort(r.arrive))} – ${esc(dshort(r.depart))}</td><td>${esc(r.source)}</td><td>${esc(r.otaRes)}</td><td>${esc(r.status)}</td><td>${money(r.total)}</td><td>${r.commission ? money(r.commission) : ''}</td></tr>`).join('')}</table></div>`;
}

/* ---------- booking requests ---------- */
function chReq() {
  const R = CHN.req.rows;
  return `<p class="hint">Guests who asked to book on your website when it is set to "Request to book". Accept to make the reservation (the guest is e-mailed), or decline with a short note.</p>
  <div class="segc"><button type="button" data-ca="reqFilter" data-s="pending" class="${CHN.reqFilter === 'pending' ? 'on' : ''}">Waiting</button><button type="button" data-ca="reqFilter" data-s="accepted" class="${CHN.reqFilter === 'accepted' ? 'on' : ''}">Accepted</button><button type="button" data-ca="reqFilter" data-s="declined" class="${CHN.reqFilter === 'declined' ? 'on' : ''}">Declined</button></div>
  ${R.length ? `<div class="wrap"><table><tr><th>Guest</th><th>Asked for</th><th>Total</th><th>Contact</th><th></th></tr>${R.map(r => `<tr><td>${esc(r.guest.last)}, ${esc(r.guest.first)}</td><td>${esc(r.typeName)}${r.rooms > 1 ? ' x ' + r.rooms : ''}<br>${esc(dshort(r.q.arrive))} – ${esc(dshort(r.q.depart))} (${r.nights} nights)</td><td>${money(r.total)}</td><td>${esc(r.guest.email)}<br>${esc(r.guest.phone)}</td><td>${r.status === 'pending' ? `<button class="btn sm blue" data-ca="reqAccept" data-id="${r.id}">Accept</button> <button class="btn sm red" data-ca="reqDecline" data-id="${r.id}">Decline</button>` : esc(r.status) + (r.confs.length ? ' · ' + esc(r.confs.join(', ')) : '')}</td></tr>`).join('')}</table></div>` : '<p class="hint">No requests here.</p>'}`;
}

/* ---------- online booking settings ---------- */
function chWebStart() {
  const s = JSON.parse(JSON.stringify(S.config.selling)), ti = JSON.parse(JSON.stringify(S.config.typeInfo || {}));
  for (const t of S.config.types) ti[t.code] = { desc: '', amen: [], maxOcc: 0, overbook: 0, online: true, photos: [], ...(ti[t.code] || {}) };
  CHN.web = { s, ti };
}
const SEC = {   // simple list editors: [key, label, type, width]
  seasons: [['name', 'Name', 'text'], ['from', 'From', 'date'], ['to', 'To', 'date'], ['mode', 'Change', 'sel:pct=Percent,amt=Dollars'], ['value', 'By', 'num']],
  plans: [['id', 'Code', 'ro'], ['name', 'Name', 'text'], ['adj', 'Price change %', 'num'], ['minPrice', 'Lowest price $', 'money'], ['maxPrice', 'Highest price $', 'money'], ['refundable', 'Refundable', 'chk'], ['active', 'On', 'chk']],
  los: [['minNights', 'From nights', 'num'], ['pct', 'Discount %', 'num']],
  promos: [['code', 'Code', 'text'], ['name', 'Name', 'text'], ['kind', 'Type', 'sel:pct=Percent off,amt=Dollars off'], ['value', 'Amount', 'num'], ['from', 'Stay from', 'date'], ['to', 'Stay to', 'date'], ['minNights', 'Min nights', 'num']],
  agents: [['name', 'Travel agent', 'text'], ['code', 'Booking code', 'text'], ['pct', 'Commission %', 'num'], ['email', 'E-mail', 'text']],
};
const SEC_NAMES = { seasons: 'Seasons (a change to the price on certain dates)', plans: 'Rates (the Best Available Rate plus others, with lowest and highest price)', los: 'Longer stay discounts', promos: 'Promo codes and vouchers', agents: 'Travel agents' };
function chList(k) {
  const cols = SEC[k], rows = CHN.web.s[k] || [], inp = (r, i, c) => { const [f, , t] = c, v = r[f], at = `data-l="${k}" data-i="${i}" data-f="${f}"`;
    if (t === 'chk') return `<input type="checkbox" ${at} ${v !== false && v ? 'checked' : ''}>`; if (t === 'ro') return `<span>${esc(v)}</span>`; if (t.startsWith('sel:')) return `<select ${at}>${t.slice(4).split(',').map(o => o.split('=')).map(o => `<option value="${o[0]}" ${v === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>`;
    return `<input ${at} type="${t === 'date' ? 'date' : 'text'}" size="${t === 'num' || t === 'money' ? 7 : t === 'date' ? 11 : 14}" value="${esc(t === 'money' ? dol(v) : v == null ? '' : (k === 'seasons' && f === 'value' && r.mode === 'amt') || (k === 'promos' && f === 'value' && r.kind === 'amt') ? dol(v) : v)}">`; };
  return `<h2>${SEC_NAMES[k]}</h2><div class="wrap"><table><tr>${cols.map(c => `<th>${c[1]}</th>`).join('')}<th></th></tr>${rows.map((r, i) => `<tr>${cols.map(c => `<td>${inp(r, i, c)}</td>`).join('')}<td><button class="btn sm" data-ca="rowDel" data-l="${k}" data-i="${i}">Remove</button></td></tr>`).join('')}</table></div><div class="bar"><button class="btn sm" data-ca="rowAdd" data-l="${k}">Add</button> <button class="btn sm blue" data-ca="listSave" data-l="${k}">Save ${k === 'plans' ? 'rates' : k === 'los' ? 'discounts' : k === 'agents' ? 'agents' : k}</button></div>`;
}
function chWeb() {
  const W = CHN.web, o = W.s, b = o.brand || {}, c = S.config, link = location.origin + '/hotel/book/' + (CHN.sell.slug || ''), ph = id => id ? `<img class="thumb" src="/hotel/book/${esc(CHN.sell.slug)}/img/${esc(id)}" alt="">` : '';
  return `<div class="card"><div class="grid"><label class="c12 sw"><input type="checkbox" id="w_en" ${o.enabled ? 'checked' : ''}> Take bookings on my website page</label>
    <div class="c12">Your booking page: <a href="${esc(link)}" target="_blank" rel="noopener">${esc(link)}</a></div>
    <label class="c6">When a guest books<select id="w_mode"><option value="instant" ${o.mode !== 'request' ? 'selected' : ''}>Confirm at once</option><option value="request" ${o.mode === 'request' ? 'selected' : ''}>Ask first (I accept or decline)</option></select></label><label class="c3">Most rooms per booking<input id="w_rooms" value="${esc(o.maxRooms)}"></label><label class="c3">Longest stay (nights)<input id="w_nights" value="${esc(o.maxNights)}"></label>
    <label class="c6">Website price change %<input id="w_mk" value="${esc(o.webMarkup || 0)}"></label><label class="c6">Phone shown<input id="w_phone" value="${esc(b.phone || '')}"></label><label class="c6">E-mail for new bookings<input id="w_email" value="${esc(b.email || '')}"></label><label class="c6">Map link (https://…)<input id="w_map" value="${esc(b.mapUrl || '')}"></label>
    <label class="c6">Short line under the name<input id="w_tag" maxlength="140" value="${esc(b.tagline || '')}"></label><label class="c3">Colour<input type="color" id="w_color" value="${esc(b.color || '#1d4f91')}"></label><label class="c12">About the hotel<textarea id="w_about" rows="4" maxlength="2500">${esc(b.about || '')}</textarea></label>
    <div class="c6">Logo ${ph(b.logoId)}<br><input type="file" accept="image/*" data-ca-file="logo"></div><div class="c6">Main picture ${ph(b.heroId)}<br><input type="file" accept="image/*" data-ca-file="hero"></div></div>
    <div class="err" id="w_err"></div><button class="btn blue" data-ca="webSave">Save online booking settings</button></div>
    <h2>Your rooms on the page</h2>${c.types.map(t => { const x = W.ti[t.code]; return `<div class="card"><b>${esc(t.name)}</b><div class="grid"><label class="c12">Describe the room<textarea data-ti="${esc(t.code)}" data-f="desc" rows="2" maxlength="1000">${esc(x.desc)}</textarea></label><label class="c6">Features (separate with commas)<input data-ti="${esc(t.code)}" data-f="amen" value="${esc((x.amen || []).join(', '))}"></label><label class="c3">Sleeps<input data-ti="${esc(t.code)}" data-f="maxOcc" size="3" value="${x.maxOcc || ''}"></label><label class="c3">Can overbook by<input data-ti="${esc(t.code)}" data-f="overbook" size="3" value="${x.overbook || 0}"></label>
      <label class="c6 sw"><input type="checkbox" data-ti="${esc(t.code)}" data-f="online" ${x.online !== false ? 'checked' : ''}> Show this room online</label><div class="c12">${(x.photos || []).map(id => `<span class="ph">${ph(id)}<button class="btn sm red" data-ca="photoDel" data-t="${esc(t.code)}" data-id="${esc(id)}">×</button></span>`).join('')}<br><input type="file" accept="image/*" data-ca-file="photo" data-t="${esc(t.code)}"></div></div></div>`; }).join('')}
    <div class="bar"><button class="btn blue" data-ca="tiSave">Save rooms</button></div>
    ${['plans', 'seasons', 'los', 'promos', 'agents'].map(chList).join('')}
    <h2>Day use</h2><div class="card"><div class="grid"><label class="c12 sw"><input type="checkbox" id="du_en" ${o.dayUse.enabled ? 'checked' : ''}> Sell day-use rooms (a few hours, no night used)</label><label class="c4">Price, percent of the night<input id="du_pct" value="${esc(o.dayUse.pct)}"></label><label class="c4">From<input type="time" id="du_from" value="${esc(o.dayUse.from)}"></label><label class="c4">To<input type="time" id="du_to" value="${esc(o.dayUse.to)}"></label></div><button class="btn blue" data-ca="duSave">Save day use</button></div>`;
}
function chRows(k) { const rows = CHN.web.s[k]; document.querySelectorAll(`[data-l="${k}"][data-f]`).forEach(el => { const r = rows[+el.dataset.i]; if (!r) return; const f = el.dataset.f; r[f] = el.type === 'checkbox' ? el.checked : el.value; }); return rows; }
function chRowsOut(k) {   // screen text -> what the server wants
  return chRows(k).map(r => { const x = { ...r };
    if (k === 'plans') { x.minPrice = r.minPrice === '' || r.minPrice == null ? 0 : (typeof r.minPrice === 'string' ? toCents(r.minPrice) : r.minPrice); x.maxPrice = r.maxPrice === '' || r.maxPrice == null ? 0 : (typeof r.maxPrice === 'string' ? toCents(r.maxPrice) : r.maxPrice); x.adj = Number(r.adj || 0); }
    if (k === 'seasons') x.value = r.mode === 'amt' ? (typeof r.value === 'string' ? toCents(r.value) : r.value) : Number(r.value);
    if (k === 'promos') x.value = r.kind === 'amt' ? (typeof r.value === 'string' ? toCents(r.value) : r.value) : Number(r.value);
    if (k === 'los') { x.minNights = Number(r.minNights); x.pct = Number(r.pct); } if (k === 'agents') x.pct = Number(r.pct || 0);
    if (k === 'promos') x.minNights = Number(r.minNights || 0); return x; });
}
const SEC_NEW = { seasons: { name: '', from: '', to: '', mode: 'pct', value: 10 }, plans: { id: '', name: '', adj: 0, minPrice: 0, maxPrice: 0, refundable: true, active: true }, los: { minNights: 3, pct: 5 }, promos: { code: '', name: '', kind: 'pct', value: 10, from: '', to: '', minNights: 0 }, agents: { name: '', code: '', pct: 10, email: '' } };
function tiRead() { document.querySelectorAll('[data-ti]').forEach(el => { const x = CHN.web.ti[el.dataset.ti], f = el.dataset.f; if (f === 'online') x.online = el.checked; else if (f === 'amen') x.amen = el.value.split(',').map(s => s.trim()).filter(Boolean); else if (f === 'maxOcc' || f === 'overbook') x[f] = Number(el.value || 0); else x[f] = el.value; }); }
async function chSaveSell(patch, label) { try { await op('sellSave', patch); S = await api('/state'); CHN.web = null; chWebStart(); CHN.msg = `<div class="note ok">${label} saved.</div>`; await chLoad(); } catch (e) { toast(e.message, true); const er = $('#w_err'); if (er) er.textContent = e.message; } }
// Pictures are made smaller in the browser before they are sent (the server keeps them under 900 KB).
function chShrink(file) { return new Promise((ok, no) => { const img = new Image(), u = URL.createObjectURL(file); img.onload = () => { const k = Math.min(1, 1400 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL('image/jpeg', 0.82)); }; img.onerror = () => no(new Error('That file is not a picture we can read.')); img.src = u; }); }

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-ca]'); if (!el) return; const a = el.dataset.ca, d = el.dataset; if (el.tagName === 'A') e.preventDefault();
  if (a === 'chxOn' || a === 'chxMsg') { el.checked = !el.checked; const want = !el.checked; return run(async () => { const r = await op('chxSwitch', a === 'chxOn' ? { on: want } : { msgOn: want }); CHN.chx = r.channex || CHN.chx; S = await api('/state'); toast(want ? 'Switched on.' : 'Switched off.'); await chLoad(); }); }
  if (a === 'chxSync' || a === 'chxFull') return run(async () => { toast('Working...'); const r = await op(a, {}); CHN.chx = r.channex || CHN.chx; toast(a === 'chxFull' ? 'Full sync sent.' : 'Synced.'); await chLoad(); });
  if (a === 'chxMk') return run(async () => { const r = await op('chxSwitch', { markup: Number($('#chx_mk').value || 0) }); CHN.chx = r.channex || CHN.chx; toast('Saved.'); await chLoad(); });
  if (a === 'chxRecover') return run(async () => { const r = await op('chxRecover', { since: $('#chx_since').value }); CHN.chx = r.channex || CHN.chx; const o = r.recovered || {}; toast((o.created || 0) + ' missing booking(s) added.'); await chLoad(); const b = $('#chxOut'); if (b) b.textContent = 'Checked ' + o.checked + ', added ' + o.created + ', already here ' + o.have + '.'; });
  if (a === 'chGo') { CHN.tab = d.tab; CHN.open = ''; CHN.old = false; view.name = 'channels'; $('#modal').innerHTML = ''; return render(); }
  if (a === 'close') { $('#modal').innerHTML = ''; return; }
  if (a === 'tab') { CHN.tab = d.tab; CHN.open = ''; CHN.old = false; return render(); }
  if (a === 'gridMove') { CHN.from = +d.d ? addDays(CHN.from || S.config.bdate, +d.d) : S.config.bdate; return chLoad(); }
  if (a === 'bulkOpen') return chBulk(); if (a === 'bulkSave') return run(chBulkSave);
  if (a === 'chOpen') { CHN.open = CHN.open === d.id ? '' : d.id; return chLoad(); }
  if (a === 'chSave') return run(() => chChanSave(d.id)); if (a === 'chPreview') return run(() => chPreview(d.id)); if (a === 'chSync') return run(() => chSync(d.id)); if (a === 'chTest') return chTestBox(d.id); if (a === 'chTestGo') return run(() => chTestGo(d.id));
  if (a === 'icalNew') return run(async () => { if (!confirm('The old link will stop working. Make a new one?')) return; await op('icalNew', { kind: d.kind, key: d.key }); await chLoad(); });
  if (a === 'feedSync') return run(async () => { await op('feedSync', { id: +d.id }); toast('Read.'); await chLoad(); });
  if (a === 'feedDelete') return run(async () => { if (!confirm('Remove this calendar? The nights it blocked are freed.')) return; await op('feedDelete', { id: +d.id }); await chLoad(); });
  if (a === 'feedAdd') return run(async () => { const [scope, key] = $('#fd_key').value.split(':'); try { await op('feedSave', { name: $('#fd_name').value, scope, [scope === 'room' ? 'room' : 'type']: key, url: $('#fd_url').value.trim() }); await chLoad(); } catch (er) { $('#fd_err').textContent = er.message; } });
  if (a === 'reqFilter') { CHN.reqFilter = d.s; return chLoad(); }
  if (a === 'reqAccept') return run(async () => { await op('breqAccept', { id: +d.id }); toast('Accepted. The guest was e-mailed.'); await refresh0(); });
  if (a === 'reqDecline') return run(async () => { const why = prompt('Why not? (the guest will read this)', ''); if (why == null) return; await op('breqDecline', { id: +d.id, reason: why }); toast('Declined. The guest was e-mailed.'); await refresh0(); });
  if (a === 'rowAdd') { chRows(d.l); CHN.web.s[d.l].push({ ...SEC_NEW[d.l] }); return $('#chBox').innerHTML = chBody(); }
  if (a === 'rowDel') { chRows(d.l); CHN.web.s[d.l].splice(+d.i, 1); return $('#chBox').innerHTML = chBody(); }
  if (a === 'listSave') return run(() => chSaveSell({ [d.l]: chRowsOut(d.l) }, 'Saved'));
  if (a === 'tiSave') return run(async () => { tiRead(); await chSaveSell({ typeInfo: CHN.web.ti }, 'Rooms'); });
  if (a === 'duSave') return run(() => chSaveSell({ dayUse: { enabled: $('#du_en').checked, pct: Number($('#du_pct').value), from: $('#du_from').value, to: $('#du_to').value } }, 'Day use'));
  if (a === 'photoDel') return run(async () => { if (!confirm('Remove this picture?')) return; await op('mediaDelete', { id: d.id }); S = await api('/state'); CHN.web = null; chWebStart(); await chLoad(); });
  if (a === 'webSave') return run(() => chSaveSell({ online: { enabled: $('#w_en').checked, mode: $('#w_mode').value, maxRooms: Number($('#w_rooms').value), maxNights: Number($('#w_nights').value), webMarkup: Number($('#w_mk').value || 0), brand: { phone: $('#w_phone').value, email: $('#w_email').value, mapUrl: $('#w_map').value, tagline: $('#w_tag').value, color: $('#w_color').value, about: $('#w_about').value } } }, 'Online booking settings'));
});
async function refresh0() { S = await api('/state'); await chLoad(); }
document.addEventListener('change', async e => {
  const f = e.target.closest('[data-ca-file]'); if (!f || !f.files[0]) return; const kind = f.dataset.caFile;
  await run(async () => {
    const url = await chShrink(f.files[0]), r = await op('mediaSave', { dataUrl: url });
    if (kind === 'photo') { tiRead(); CHN.web.ti[f.dataset.t].photos = (CHN.web.ti[f.dataset.t].photos || []).concat(r.id).slice(0, 8); await chSaveSell({ typeInfo: CHN.web.ti }, 'Picture'); }
    else await chSaveSell({ online: { brand: { [kind === 'logo' ? 'logoId' : 'heroId']: r.id } } }, 'Picture');
  });
});
