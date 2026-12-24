// Hotel Desk: the OTA page (owner, Dec 24 2026). Loaded after channels.js, which draws the frame and keeps its older tabs.
// "OTA" / online = the booking sites AND the hotel's own booking website.
// Here: Rooms to sell, Rates (OTA price), Rules, "Stop all OTA sales today", the "this room is for the OTAs only" question, and the small words in the room pickers.
'use strict';
const OTA_WORD = { ota: 'OTA only', walkin: 'Walk-in only', both: 'Both' };
const otaSell = no => { const r = S.config.rooms.find(x => x.no === no); return r && (r.sell === 'ota' || r.sell === 'walkin') ? r.sell : 'both'; };
const otaTagWord = no => { const s = otaSell(no); return s === 'both' ? '' : ' · ' + OTA_WORD[s]; };
const otaOnline = r => !!(r && (r.channel || r.market === 'OTA' || /^(expedia|booking\.com|agoda|airbnb|hotels\.com|vrbo|website|priceline|trip\.com|hostelworld)/i.test(String(r.source || ''))));
// 2 = a room meant for the other side (pickers put it last)
const otaRank = (room, online) => { const s = room.sell === 'ota' || room.sell === 'walkin' ? room.sell : 'both'; return s === 'both' ? 1 : (s === 'ota') === !!online ? 0 : 2; };
// For the desk: rooms of this type are left, but every one of them is "OTA only".
function otaOnlyLeft(type, from, to, exceptId) {
  if (!(from < to) || !S.config.rooms.some(x => x.type === type && x.sell === 'ota') || availOfType(type, from, to, exceptId) < 1) return false;
  for (let d = from; d < to; d = addDays(d, 1)) {
    const next = addDays(d, 1), open = S.config.rooms.filter(x => x.type === type && x.sell !== 'ota' && roomFree(x.no, d, next, exceptId)).length;
    const waiting = S.res.filter(r => r.type === type && !r.room && r.id !== exceptId && !r.dayUse && ['reserved', 'inhouse'].includes(r.status) && !otaOnline(r) && r.arrive <= d && d < r.depart).length;
    if (open - waiting <= 0) return true;
  }
  return false;
}
// The window before a walk-in goes into an "OTA only" room. Answers 'use' (that room anyway), 'other' (the offered room) or '' (cancel).
function otaAskBox(w) {
  return new Promise(done => {
    const old = $('#otaAsk'); if (old) old.remove();
    $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="otaAsk"><div class="mbox sm otaask" role="alertdialog" aria-labelledby="otaAskT" aria-describedby="otaAskM">
      <h2 id="otaAskT">${esc(w.title)}</h2><p id="otaAskM">${esc(w.why)}</p><p><b>${esc(w.offer)}</b></p>
      <div class="mfoot"><button type="button" class="btn" data-o="">Cancel</button><button type="button" class="btn" data-o="use">Use ${esc(w.room)} anyway</button>${w.other ? `<button type="button" class="btn green" data-o="other">Use ${esc(w.other)}</button>` : ''}</div></div></div>`);
    const box = $('#otaAsk'), fin = v => { box.remove(); document.removeEventListener('keydown', key, true); done(v); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fin(''); } };
    document.addEventListener('keydown', key, true);
    box.addEventListener('click', e => { const b = e.target.closest('[data-o]'); e.stopPropagation(); if (b) fin(b.dataset.o); });
    setTimeout(() => { const b = box.querySelector('[data-o=other]') || box.querySelector('[data-o=""]'); if (b) b.focus(); }, 30);
  });
}

/* ---------- the top of the page: stop button and notes ---------- */
function otaTop() {
  const O = CHN.ota, box = $('#otaStopBox'), note = $('#otaNote'); if (!O || !box || !note) return;
  if (!$('.otasay') && typeof otaSayBox === 'function') box.parentElement.insertAdjacentHTML('afterend', otaSayBox());   // once per page, so words being typed stay
  box.innerHTML = O.stop ? '<button type="button" class="btn green" data-ca="otaStart">Start selling again</button>' : '<button type="button" class="btn red" data-ca="otaStopAsk">Stop all OTA sales today</button>';
  note.innerHTML = (O.stop ? `<div class="otawarn">All OTA sales are stopped for tonight (${esc(dshort(O.bdate))}). Your front desk works as always. It ends by itself after the night audit.</div>` : '') +
    (O.connected.length ? '' : '<div class="otawarn soft">No booking site is connected yet, and your booking website is not switched on. You can set everything here now; it takes effect as soon as you connect.</div>');
}

/* ---------- Rooms to sell ---------- */
const otaList = a => a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const otaRoomsText = a => a.length ? (a.length === 1 ? 'Room ' : 'Rooms ') + otaList(a.slice(0, 8)) + (a.length > 8 ? ' and more' : '') : '';
function otaCard(t, desk) {
  const O = CHN.ota, mine = O.rooms.filter(r => r.type === t.code), n = desk ? t.desk : t.online;
  let sub;
  if (desk) sub = otaRoomsText(mine.filter(r => r.tonight === 'Empty' && r.sell !== 'ota').map(r => r.no)) || (n ? '' : 'No room left for a walk-in');
  else if (n) sub = otaRoomsText(mine.filter(r => r.shown === 'Yes').map(r => r.no));
  else {
    const taken = mine.filter(r => r.sell !== 'walkin' && r.tonight === 'Taken').map(r => r.no), walk = mine.filter(r => r.sell === 'walkin' && r.tonight === 'Empty').map(r => r.no);
    sub = O.stop ? 'You stopped OTA sales for tonight.' : [taken.length ? otaList(taken.slice(0, 6)) + (taken.length === 1 ? ' is taken.' : ' are taken.') : '', walk.length ? otaList(walk.slice(0, 6)) + (walk.length === 1 ? ' is empty but walk-in only.' : ' are empty but walk-in only.') : ''].join(' ').trim();
  }
  return `<div class="card otanum"><div class="hint">${esc(t.name)} ${desk ? 'at your front desk' : 'on the OTAs'} tonight</div><b class="${n ? 'ok' : 'no'}">${n ? n + ' left' : 'Sold out'}</b><div class="hint">${esc(sub)}</div></div>`;
}
function otaRooms() {
  const O = CHN.ota; if (!O.types.length) return '<p class="hint">Add your rooms in Setup first.</p>';
  if (CHN.type && !O.types.some(t => t.code === CHN.type)) CHN.type = '';
  CHN.ticked = CHN.ticked || new Set();
  const first = O.types.find(t => t.code === CHN.type) || O.types.find(t => t.mixed) || O.types[0], second = !CHN.type && O.types.find(t => t !== first);
  const rows = O.rooms.filter(r => !CHN.type || r.type === CHN.type).sort((a, b) => String(a.no).localeCompare(String(b.no), 'en', { numeric: true }));
  const name = c => (O.types.find(t => t.code === c) || {}).name || c;
  const pill = (v, k) => `<span class="badge ${k}">${esc(v)}</span>`;
  const TON = { Taken: 'r', Empty: 'g', 'Out of order': 'a', Held: 'a' };
  return `<div class="otacards">${otaCard(first)}${otaCard(first, true)}${second ? otaCard(second) : ''}</div>
  <div class="card otarooms"><div class="otahead2"><b>Which rooms can the OTAs sell?</b><button type="button" class="btn" data-ca="otaTicked">Change ticked rooms…</button></div>
  ${O.types.length > 1 ? `<div class="segc otatypes"><button type="button" data-ca="otaType" data-t="" class="${CHN.type ? '' : 'on'}">All rooms</button>${O.types.map(t => `<button type="button" data-ca="otaType" data-t="${esc(t.code)}" class="${CHN.type === t.code ? 'on' : ''}">${esc(t.name)}</button>`).join('')}</div>` : ''}
  <table class="otat"><tr><th><input type="checkbox" data-ca="otaAllTick" aria-label="Tick all rooms"></th><th>Room</th><th>Type</th><th>Who can rent it</th><th>Tonight</th><th>Shown on OTAs tonight</th></tr>
  ${rows.map(r => `<tr class="${r.sell === 'both' ? '' : 'set'}"><td class="tk"><input type="checkbox" class="ota_tk" value="${esc(r.no)}" ${CHN.ticked.has(r.no) ? 'checked' : ''} aria-label="Tick room ${esc(r.no)}"></td><td class="no"><b>${esc(r.no)}</b></td><td class="ty">${esc(name(r.type))}</td>
    <td class="who"><div class="otaseg" role="group" aria-label="Who can rent room ${esc(r.no)}">${['ota', 'walkin', 'both'].map(s => `<button type="button" data-ca="otaSell" data-no="${esc(r.no)}" data-s="${s}" class="${r.sell === s ? 'on ' + s : ''}" aria-pressed="${r.sell === s}">${OTA_WORD[s]}</button>`).join('')}</div></td>
    <td class="tn" data-l="Tonight">${pill(r.tonight, TON[r.tonight] || 's')}</td><td class="sh" data-l="On OTAs">${pill(r.shown, r.shown === 'Yes' ? 'g' : r.shown === 'No, walk-in only' || r.shown === 'No, sales stopped' ? 'a' : 's')}</td></tr>`).join('')}</table></div><div class="otaend"></div>`;
}
async function otaSetSell(nos, sell) {
  await op('roomSell', { nos, sell }); S = await api('/state'); CHN.web = null; toast('Saved'); await chLoad();
}
function otaTickedBox() {
  const nos = [...(CHN.ticked || [])]; if (!nos.length) return toast('Tick one or more rooms first.', true);
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle thin">Change ${nos.length} ticked ${nos.length === 1 ? 'room' : 'rooms'}</div><p class="hint">${esc(otaRoomsText(nos))}. Who can rent ${nos.length === 1 ? 'it' : 'them'}?</p>
    <div class="otabig">${['ota', 'walkin', 'both'].map(s => `<button type="button" class="btn" data-ca="otaTickedGo" data-s="${s}">${OTA_WORD[s]}</button>`).join('')}</div><div class="mfoot"><button type="button" class="btn" data-ca="close">Cancel</button></div></div></div>`;
}

/* ---------- Rates: the OTA price ---------- */
const otaExtra = x => x.amt ? (x.amt / 100).toFixed(2) : String(x.pct || 0);
function otaRates() {
  if (CHN.old) return `<div class="bar"><button type="button" class="btn" data-ca="otaNew">‹ Back to OTA prices</button></div>` + chAri();
  const O = CHN.ota, G = CHN.ari, pick = CHN.list || 'all', cur = O.lists.find(x => x.id === (pick === 'all' ? O.list : pick)) || O.lists[0], differ = pick === 'all' && O.lists.some(x => x.pct !== cur.pct || x.amt !== cur.amt);
  const day = d => WEEK[(new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7] + ' ' + Number(d.slice(8));
  const cell = t => r => { const out = r.stop || r.online <= 0, notes = [r.otaTyped ? 'typed' : '', r.minstay ? 'min ' + r.minstay + ' nights' : '', r.cta ? 'no arrivals' : '', r.ctd ? 'no departures' : '', r.stop ? 'stopped' : ''].filter(Boolean).join(', ');
    return `<td class="${out ? 'out' : ''}"><button type="button" data-ca="otaDay" data-t="${esc(t.code)}" data-d="${r.d}" aria-label="${esc(t.name + ' ' + day(r.d))}"><b>${out ? 'Sold out' : r.online + ' left'}</b><span>$${money(r.otaRate)}</span>${notes ? '<span>' + esc(notes) + '</span>' : ''}</button></td>`; };
  return `<div class="card otaprice"><div class="otapl"><b>OTA price</b><div class="hint">Your walk-in price plus the amount you pick</div></div>
    <label class="inl">Add <input id="op_val" inputmode="decimal" value="${esc(otaExtra(cur))}"></label><select id="op_kind" aria-label="Percent or dollars"><option value="pct">percent</option><option value="amt" ${cur.amt ? 'selected' : ''}>dollars</option></select>
    <label class="inl">Different for one OTA <select id="op_list"><option value="all">Same for all OTAs</option>${O.lists.map(x => `<option value="${esc(x.id)}" ${pick === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <button type="button" class="btn blue" data-ca="otaPriceSave">Save</button>${differ ? '<div class="hint c12">Your OTAs have different amounts now. Save here makes them all the same.</div>' : ''}<div class="err" id="op_err"></div></div>
  <div class="card otagrid"><div class="otahead2"><span class="bar"><button type="button" class="btn" data-ca="gridMove" data-d="-7">‹ Earlier</button> <button type="button" class="btn" data-ca="gridMove" data-d="0">Today</button> <button type="button" class="btn" data-ca="gridMove" data-d="7">Later ›</button></span><button type="button" class="btn blue" data-ca="otaDates">Change prices for dates…</button></div>
  <div class="wrap"><table class="arit otag"><tr><th>Shown on the OTAs</th>${G.types[0] ? G.types[0].rows.map(r => `<th>${esc(day(r.d))}</th>`).join('') : ''}</tr>${G.types.filter(t => t.total).map(t => `<tr><th>${esc(t.name)}<span>${t.otaRooms} OTA ${t.otaRooms === 1 ? 'room' : 'rooms'}. Walk-in $${money(t.rows[0].walk)}</span></th>${t.rows.map(cell(t)).join('')}</tr>`).join('')}</table></div></div>
  <p class="hint">Click any box to change that day. Changing an OTA price never changes your walk-in price.</p>
  <div class="bar"><button type="button" class="btn" data-ca="otaOld">Rate plans and room limits…</button></div>`;
}
function otaDayBox(type, d) {
  const t = CHN.ari.types.find(x => x.code === type), r = t && t.rows.find(x => x.d === d); if (!r) return;
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle thin">${esc(t.name)}, ${esc(dshort(d))}</div><p class="hint">Walk-in price $${money(r.walk)}. This is the price on the OTAs for this one night.</p>
    <label>OTA price<input id="od_v" inputmode="decimal" value="${(r.otaRate / 100).toFixed(2)}"></label><div class="err" id="od_err"></div>
    <div class="mfoot"><button type="button" class="btn" data-ca="close">Cancel</button>${r.otaTyped ? `<button type="button" class="btn" data-ca="otaDayClear" data-t="${esc(type)}" data-d="${d}">Back to normal</button>` : ''}<button type="button" class="btn blue" data-ca="otaDaySave" data-t="${esc(type)}" data-d="${d}">Save</button></div></div></div>`;
}
const otaDays = () => `<div class="c12"><b>Days of the week</b> <span class="hint">(none ticked means every day)</span><br>${WEEK.map((d, i) => `<label class="inl"><input type="checkbox" class="ob_day" value="${i}"> ${d}</label>`).join(' ')}</div>`;
const otaTypeTicks = () => `<div class="c12"><b>Room types</b><br>${S.config.types.map(t => `<label class="inl"><input type="checkbox" class="ob_type" value="${esc(t.code)}" checked> ${esc(t.name)}</label>`).join(' ')}</div>`;
const otaPicked = () => ({ types: [...document.querySelectorAll('.ob_type:checked')].map(x => x.value), days: [...document.querySelectorAll('.ob_day:checked')].map(x => (+x.value + 1) % 7) });
function otaDatesBox() {
  const t0 = CHN.from || S.config.bdate;
  $('#modal').innerHTML = `<div class="mback"><div class="mbox"><div class="mtitle thin">Change prices for dates</div><p class="hint">These are OTA prices only. Your walk-in price stays as it is.</p><div class="grid">
    <label class="c6">First date<input type="date" id="ob_from" value="${t0}"></label><label class="c6">Last date<input type="date" id="ob_to" value="${addDays(t0, 6)}"></label>${otaDays()}${otaTypeTicks()}
    <label class="c6">OTA price per night<input id="ob_v" inputmode="decimal" placeholder="e.g. 99.00"></label></div><div id="ob_err" class="err"></div>
    <div class="mfoot"><button type="button" class="btn" data-ca="close">Cancel</button><button type="button" class="btn" data-ca="otaDatesClear">Back to normal</button><button type="button" class="btn blue" data-ca="otaDatesSave">Save</button></div></div></div>`;
}
async function otaPriceRange(from, to, types, days, value, errBox) {
  const cents = value == null ? null : toCents(value);
  if (value != null && !(cents > 0)) { const e = $(errBox); if (e) e.textContent = 'Type the price.'; return; }
  try { await op('ariBulk', { from, to, types, days, plan: '@ota', set: { rate: value == null ? { mode: 'clear' } : { mode: 'set', value: cents } } }); $('#modal').innerHTML = ''; toast('Saved'); await chLoad(); }
  catch (e) { const el = $(errBox); if (el) el.textContent = e.message; else toast(e.message, true); }
}

/* ---------- Rules ---------- */
function otaRules() {
  const G = CHN.ari, t0 = S.config.bdate, yes = (id, label) => `<label class="c4">${label}<select id="or_${id}"><option value="keep">Leave as is</option><option value="1">Turn on</option><option value="0">Turn off</option></select></label>`;
  const now = [];
  for (const t of G.types) {
    let run = null; const push = () => { if (run) now.push(run); run = null; };
    for (const r of t.rows) {
      const words = [r.minstay ? 'shortest stay ' + r.minstay : '', r.maxstay ? 'longest stay ' + r.maxstay : '', r.cta ? 'no arrivals' : '', r.ctd ? 'no departures' : '', r.stop ? 'selling stopped' : ''].filter(Boolean).join(', ');
      if (run && run.words === words) { run.to = r.d; continue; } push(); if (words) run = { t: t.name, words, from: r.d, to: r.d };
    }
    push();
  }
  return `<div class="card"><p class="hint">Rules for online bookings. Pick the dates and room types, then what to change. "Leave as is" or an empty box changes nothing.</p><div class="grid">
    <label class="c6">First date<input type="date" id="ob_from" value="${t0}"></label><label class="c6">Last date<input type="date" id="ob_to" value="${addDays(t0, 6)}"></label>${otaDays()}${otaTypeTicks()}
    <label class="c6">Shortest stay (nights)<input id="or_min" type="number" min="0" placeholder="leave blank; 0 takes the rule off"></label><label class="c6">Longest stay (nights)<input id="or_max" type="number" min="0" placeholder="leave blank; 0 takes the rule off"></label>
    ${yes('cta', 'No arrivals on that day')}${yes('ctd', 'No departures on that day')}${yes('stop', 'Stop selling')}</div><div id="or_err" class="err"></div><button type="button" class="btn blue" data-ca="otaRulesSave">Save rules</button></div>
  <h2>Rules in the next 60 days</h2>${now.length ? `<div class="wrap"><table><tr><th>Room type</th><th>Dates</th><th>Rule</th></tr>${now.map(x => `<tr><td>${esc(x.t)}</td><td>${esc(dshort(x.from))}${x.to === x.from ? '' : ' to ' + esc(dshort(x.to))}</td><td>${esc(x.words)}</td></tr>`).join('')}</table></div>` : '<p class="hint">No rules. Every night can be booked.</p>'}`;
}
async function otaRulesSave() {
  const v = id => $('#or_' + id).value, set = {}, p = otaPicked();
  for (const k of ['min', 'max']) if (v(k) !== '') set[k + 'stay'] = Math.round(Number(v(k)));
  for (const k of ['cta', 'ctd', 'stop']) if (v(k) !== 'keep') set[k] = v(k) === '1';
  if (!Object.keys(set).length) return ($('#or_err').textContent = 'Pick something to change.');
  try { await op('ariBulk', { from: $('#ob_from').value, to: $('#ob_to').value, types: p.types, days: p.days, set }); toast('Saved'); await chLoad(); }
  catch (e) { $('#or_err').textContent = e.message; }
}

/* ---------- clicks ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-ca]'); if (!el) return; const a = el.dataset.ca, d = el.dataset;
  if (a === 'otaSell') { if (!el.classList.contains('on')) run(() => otaSetSell([d.no], d.s)); }
  else if (a === 'otaType') { CHN.type = d.t; otaDraw(); }
  else if (a === 'otaTicked') otaTickedBox();
  else if (a === 'otaTickedGo') run(async () => { const nos = [...CHN.ticked]; $('#modal').innerHTML = ''; CHN.ticked = new Set(); await otaSetSell(nos, d.s); });
  else if (a === 'otaAllTick') { CHN.ticked = new Set(); document.querySelectorAll('.ota_tk').forEach(x => { x.checked = el.checked; if (el.checked) CHN.ticked.add(x.value); }); }
  else if (a === 'otaStopAsk') run(async () => {
    const yes = await askBox('Stop all OTA sales today?', `<p>Tonight (${esc(dshort(CHN.ota.bdate))}) your booking sites and your own booking website will show sold out.</p><p>Walk-ins and the front desk work as always. Bookings you already have stay. It ends by itself after tonight's night audit, and you can start selling again any time.</p>`, 'Stop OTA sales');
    if (yes) { await op('otaStop', { on: true }); toast('OTA sales are stopped for tonight.'); await chLoad(); }
  });
  else if (a === 'otaStart') run(async () => { await op('otaStop', { on: false }); toast('Selling on the OTAs again.'); await chLoad(); });
  else if (a === 'otaPriceSave') run(async () => {
    const kind = $('#op_kind').value, raw = $('#op_val').value.trim(), value = kind === 'amt' ? (raw === '' ? '' : toCents(raw)) : raw;
    try { await op('otaPrice', { list: $('#op_list').value, kind, value }); S = await api('/state'); CHN.web = null; toast('Saved'); await chLoad(); } catch (x) { $('#op_err').textContent = x.message; }
  });
  else if (a === 'otaDay') otaDayBox(d.t, d.d);
  else if (a === 'otaDaySave') run(() => otaPriceRange(d.d, d.d, [d.t], [], $('#od_v').value, '#od_err'));
  else if (a === 'otaDayClear') run(() => otaPriceRange(d.d, d.d, [d.t], [], null, '#od_err'));
  else if (a === 'otaDates') otaDatesBox();
  else if (a === 'otaDatesSave' || a === 'otaDatesClear') run(() => { const p = otaPicked(); return otaPriceRange($('#ob_from').value, $('#ob_to').value, p.types, p.days, a === 'otaDatesClear' ? null : $('#ob_v').value, '#ob_err'); });
  else if (a === 'otaRulesSave') run(otaRulesSave);
  else if (a === 'otaOld') { CHN.old = true; chLoad(); }
  else if (a === 'otaNew') { CHN.old = false; chLoad(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'op_list') { CHN.list = e.target.value === 'all' ? '' : e.target.value; chLoad(); }
  if (e.target.classList && e.target.classList.contains('ota_tk')) { CHN.ticked = CHN.ticked || new Set(); CHN.ticked[e.target.checked ? 'add' : 'delete'](e.target.value); }
});
