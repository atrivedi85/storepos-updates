// Hotel Desk: the "Online sales" page (owner, Dec 24 2026). Loaded after channels.js, which draws the frame and keeps its older tabs.
// Three separate places a room can be sold: OTA (the booking sites), Hotel website (the hotel's own), Walk-in (the front desk).
// Here: Rooms to sell, OTA (Prices and Rules), "Stop today", the "this room is not for walk-ins" question, and the small words in the room pickers.
'use strict';
const PLACE_KEYS = ['ota', 'web', 'walkin'], PLACE_WORD = { ota: 'OTA', web: 'Hotel website', walkin: 'Walk-in' }, PLACE_SHORT = { ota: 'OTA', web: 'Website', walkin: 'Walk-in' };
const roomPlaces = r => { const l = String(r && r.sell || '').split('+'), p = PLACE_KEYS.filter(k => l.includes(k)); return p.length ? p : PLACE_KEYS; };   // nothing set = all three
const sellWords = no => { const p = roomPlaces(S.config.rooms.find(x => x.no === no)); return p.length === 3 ? 'Everywhere' : p.length === 1 ? PLACE_WORD[p[0]] + ' only' : p.map((k, i) => (i && k === 'web' ? 'hotel website' : i && k === 'walkin' ? 'walk-in' : PLACE_WORD[k])).join(' and '); };
const otaTagWord = no => { const p = roomPlaces(S.config.rooms.find(x => x.no === no)); return p.length === 3 ? '' : ' · ' + (p.length === 1 ? PLACE_SHORT[p[0]] + ' only' : p.map(k => PLACE_SHORT[k]).join(' + ')); };
const placeOfRes = r => !r ? 'walkin' : r.channel === 'web' || (!r.channel && /^website/i.test(String(r.source || ''))) ? 'web' : r.channel || r.market === 'OTA' || /^(expedia|booking\.com|agoda|airbnb|hotels\.com|vrbo|priceline|trip\.com|hostelworld)/i.test(String(r.source || '')) ? 'ota' : 'walkin';
// Which room to offer first: 2 = not meant for this guest (pickers put it last), else the fewer places a room is open to, the sooner.
const otaRank = (room, res) => { const p = roomPlaces(room); return p.includes(placeOfRes(res)) ? p.length / 3 : 2; };
// For the desk: rooms of this type are left, but none of them is open to walk-ins.
function otaOnlyLeft(type, from, to, exceptId) {
  const walk = x => roomPlaces(x).includes('walkin');
  if (!(from < to) || !S.config.rooms.some(x => x.type === type && !walk(x)) || availOfType(type, from, to, exceptId) < 1) return false;
  for (let d = from; d < to; d = addDays(d, 1)) {
    const next = addDays(d, 1), open = S.config.rooms.filter(x => x.type === type && walk(x) && roomFree(x.no, d, next, exceptId)).length;
    const waiting = S.res.filter(r => r.type === type && !r.room && r.id !== exceptId && !r.dayUse && ['reserved', 'inhouse'].includes(r.status) && placeOfRes(r) === 'walkin' && r.arrive <= d && d < r.depart).length;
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
  const ota = !!O.stop.ota, web = !!O.stop.web, tab = CHN.tab;
  const again = (where, label) => `<button type="button" class="btn green" data-ca="otaStart" data-w="${where}">${label}</button>`;
  if (tab === 'rooms') box.innerHTML = (ota || web ? again('all', 'Start selling again') : '') + (ota && web ? '' : '<button type="button" class="btn red" data-ca="otaStopPick">Stop today…</button>');
  else if (tab === 'ari' || tab === 'rules') box.innerHTML = ota ? again('ota', 'Start selling on the OTAs again') : '<button type="button" class="btn red" data-ca="otaStopAsk" data-w="ota">Stop all OTA sales today</button>';
  else box.innerHTML = '';
  if (tab === 'web') return void (note.innerHTML = '');   // the Hotel website tab says these itself
  const off = [ota ? 'OTA' : '', web ? 'hotel website' : ''].filter(Boolean).join(' and ');
  note.innerHTML = (off ? `<div class="otawarn">${esc(off.charAt(0).toUpperCase() + off.slice(1))} sales are stopped for tonight (${esc(dshort(O.bdate))}). Your front desk works as always. It ends by itself after the night audit.</div>` : '') +
    (tab !== 'ari' && tab !== 'rules' || O.connected.length ? '' : '<div class="otawarn soft">No booking site is connected yet. You can set everything here now; it takes effect as soon as you connect.</div>') +
    (tab === 'rooms' && !O.webOn ? '<div class="otawarn soft">Booking on your hotel website is switched off. You can still choose its rooms here; turn it on in the Hotel website tab.</div>' : '');
}

/* ---------- Rooms to sell ---------- */
const otaList = a => a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const otaRoomsText = a => a.length ? (a.length === 1 ? 'Room ' : 'Rooms ') + otaList(a.slice(0, 8)) + (a.length > 8 ? ' and more' : '') : '';
const CARD_WORD = { ota: 'OTA', web: 'Website', walkin: 'Front desk' };
function otaCard(t) {
  const O = CHN.ota, mine = O.rooms.filter(r => r.type === t.code), why = [];
  const cols = PLACE_KEYS.map(p => {
    const n = t[p], some = list => list.slice(0, 4).join(', ') + (list.length > 4 ? '…' : '');
    let sub;
    if (p === 'web' && !O.webOn) sub = 'Website is off';
    else if (n) sub = some(mine.filter(r => r.shown[p] === 'Yes').map(r => r.no));
    else if (O.stop[p]) sub = 'Stopped today';
    else if (!t.open[p]) sub = 'No room set for it';
    else {
      sub = 'None free';
      const other = mine.filter(r => !r.places.includes(p) && r.tonight === 'Empty').map(r => r.no);
      if (other.length) why.push(`${CARD_WORD[p]} is sold out: ${otaList(other.slice(0, 5))} ${other.length === 1 ? 'is empty but is' : 'are empty but are'} not for ${p === 'ota' ? 'OTA' : p === 'web' ? 'the website' : 'walk-ins'}.`);
    }
    return `<div class="otacol"><span>${CARD_WORD[p]}</span><b class="${n ? 'ok' : 'no'}">${n ? n + ' left' : 'Sold out'}</b><small>${esc(sub)}</small></div>`;
  }).join('');
  return `<div class="card otanum"><div class="hint">${esc(t.name)} tonight</div><div class="otacols">${cols}</div>${why.map(w => `<p class="hint">${esc(w)}</p>`).join('')}</div>`;
}
// "Selling tonight" in words: where this room can be taken right now, and why not elsewhere.
function otaSelling(r) {
  const open = PLACE_KEYS.filter(p => r.places.includes(p)), yes = open.filter(p => r.shown[p] === 'Yes'), no = open.filter(p => r.shown[p] !== 'Yes'), why = p => r.shown[p].replace(/^No, /, '');
  const badge = (v, k) => `<span class="badge ${k}">${esc(v)}</span>`;
  if (!yes.length && no.every(p => why(p) === why(no[0]))) return badge('No, ' + why(no[0]), 'a');
  return (yes.length ? badge(yes.map(p => CARD_WORD[p]).join(', '), 'g') : '') + no.map(p => ' ' + badge(CARD_WORD[p] + ': ' + why(p), 'a')).join('');
}
function otaRooms() {
  const O = CHN.ota; if (!O.types.length) return '<p class="hint">Add your rooms in Setup first.</p>';
  if (CHN.type && !O.types.some(t => t.code === CHN.type)) CHN.type = '';
  CHN.ticked = CHN.ticked || new Set();
  const rows = O.rooms.filter(r => !CHN.type || r.type === CHN.type).sort((a, b) => String(a.no).localeCompare(String(b.no), 'en', { numeric: true }));
  const name = c => (O.types.find(t => t.code === c) || {}).name || c;
  const TON = { Taken: 'r', Empty: 'g', 'Out of order': 'a', Held: 'a' };
  const btn = (r, p) => { const on = r.places.includes(p); return `<button type="button" data-ca="otaPlace" data-no="${esc(r.no)}" data-p="${p}" class="${on ? 'on ' + p : ''}" aria-pressed="${on}"><i aria-hidden="true">${on ? '✓' : ''}</i>${PLACE_WORD[p]}</button>`; };
  return `<div class="otacards">${O.types.filter(t => !CHN.type || t.code === CHN.type).map(otaCard).join('')}</div>
  <div class="card otarooms"><div class="otahead2"><div><b>Where is each room sold?</b><div class="hint">Green check = that place can sell the room. Press to turn it on or off.</div></div><button type="button" class="btn" data-ca="otaTicked">Change ticked rooms…</button></div>
  ${O.types.length > 1 ? `<div class="segc otatypes"><button type="button" data-ca="otaType" data-t="" class="${CHN.type ? '' : 'on'}">All rooms</button>${O.types.map(t => `<button type="button" data-ca="otaType" data-t="${esc(t.code)}" class="${CHN.type === t.code ? 'on' : ''}">${esc(t.name)}</button>`).join('')}</div>` : ''}
  <table class="otat"><tr><th><input type="checkbox" data-ca="otaAllTick" aria-label="Tick all rooms"></th><th>Room</th><th>Type</th><th>Sell it on</th><th>Tonight</th><th>Selling tonight</th></tr>
  ${rows.map(r => `<tr class="${r.places.length === 3 ? '' : 'set'}"><td class="tk"><input type="checkbox" class="ota_tk" value="${esc(r.no)}" ${CHN.ticked.has(r.no) ? 'checked' : ''} aria-label="Tick room ${esc(r.no)}"></td><td class="no"><b>${esc(r.no)}</b></td><td class="ty">${esc(name(r.type))}</td>
    <td class="who"><div class="otaplaces" role="group" aria-label="Where room ${esc(r.no)} is sold">${PLACE_KEYS.map(p => btn(r, p)).join('')}</div></td>
    <td class="tn" data-l="Tonight"><span class="badge ${TON[r.tonight] || 's'}">${esc(r.tonight)}</span></td><td class="sh" data-l="Selling">${otaSelling(r)}</td></tr>`).join('')}</table></div><div class="otaend"></div>`;
}
async function otaSetSell(args) {
  await op('roomSell', args); S = await api('/state'); CHN.web = null; toast('Saved'); await chLoad();
}
function otaPlaceClick(no, p) {
  const r = CHN.ota.rooms.find(x => x.no === no); if (!r) return;
  const on = r.places.includes(p);
  if (on && r.places.length === 1) return toast(`Room ${no} has to be sold somewhere. Turn another place on first.`, true);
  run(() => otaSetSell(on ? { nos: [no], remove: p } : { nos: [no], add: p }));
}
function otaTickedBox() {
  const nos = [...(CHN.ticked || [])]; if (!nos.length) return toast('Tick one or more rooms first.', true);
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle thin">Change ${nos.length} ticked ${nos.length === 1 ? 'room' : 'rooms'}</div><p class="hint">${esc(otaRoomsText(nos))}. Where should ${nos.length === 1 ? 'it' : 'they'} be sold?</p>
    <div class="otabig">${PLACE_KEYS.map(p => `<label class="otapick"><input type="checkbox" class="ot_place" value="${p}" checked> ${PLACE_WORD[p]}</label>`).join('')}</div><div class="err" id="ot_err"></div><div class="mfoot"><button type="button" class="btn" data-ca="close">Cancel</button><button type="button" class="btn blue" data-ca="otaTickedGo">Save</button></div></div></div>`;
}
const STOP_SAY = { ota: ['Stop all OTA sales today?', 'your booking sites', 'Stop OTA sales', 'OTA sales are'], web: ['Stop website bookings today?', 'your hotel website', 'Stop website bookings', 'Website bookings are'], all: ['Stop OTA and website sales today?', 'your booking sites and your hotel website', 'Stop both', 'OTA and website sales are'] };
async function otaStopAsk(where) {
  const [title, who, ok, done] = STOP_SAY[where];
  const yes = await askBox(title, `<p>Tonight (${esc(dshort(CHN.ota.bdate))}) ${who} will show sold out.</p><p>Walk-ins and the front desk work as always. Bookings you already have stay. It ends by itself after tonight's night audit, and you can start selling again any time.</p>`, ok);
  if (yes) { await op('otaStop', { on: true, where }); toast(done + ' stopped for tonight.'); await chLoad(); }
}
function otaStopPick() {
  const O = CHN.ota;
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle thin">Stop today…</div><p class="hint">What should stop selling for tonight?</p>
    <div class="otabig">${[['ota', 'OTA'], ['web', 'Hotel website'], ['all', 'Both']].filter(([w]) => w === 'all' ? !O.stop.ota && !O.stop.web : !O.stop[w]).map(([w, l]) => `<button type="button" class="btn" data-ca="otaStopGo" data-w="${w}">${l}</button>`).join('')}</div><div class="mfoot"><button type="button" class="btn" data-ca="close">Cancel</button></div></div></div>`;
}

/* ---------- Rates: the OTA price ---------- */
const otaExtra = x => x.amt ? (x.amt / 100).toFixed(2) : String(x.pct || 0);
function otaRates() {
  if (CHN.old) return `<div class="bar"><button type="button" class="btn" data-ca="otaNew">‹ Back to OTA prices</button></div>` + chAri();
  const O = CHN.ota, G = CHN.ari, pick = CHN.list || 'all', cur = (pick !== 'all' && O.lists.find(x => x.id === pick)) || O.ota, differ = pick === 'all' && O.lists.some(x => x.pct !== cur.pct || x.amt !== cur.amt);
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
  return `<div class="card"><p class="hint">Rules for OTA bookings only; your hotel website and front desk are not changed here. Pick the dates and room types, then what to change. "Leave as is" or an empty box changes nothing.</p><div class="grid">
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
  try { await op('ariBulk', { from: $('#ob_from').value, to: $('#ob_to').value, types: p.types, days: p.days, set, place: 'ota' }); toast('Saved'); await chLoad(); }
  catch (e) { $('#or_err').textContent = e.message; }
}

/* ---------- clicks ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-ca]'); if (!el) return; const a = el.dataset.ca, d = el.dataset;
  if (a === 'otaPlace') otaPlaceClick(d.no, d.p);
  else if (a === 'otaType') { CHN.type = d.t; otaDraw(); }
  else if (a === 'otaTicked') otaTickedBox();
  else if (a === 'otaTickedGo') {
    const places = [...document.querySelectorAll('.ot_place:checked')].map(x => x.value);
    if (!places.length) return void ($('#ot_err').textContent = 'Tick at least one: OTA, Hotel website or Walk-in.');
    run(async () => { const nos = [...CHN.ticked]; $('#modal').innerHTML = ''; CHN.ticked = new Set(); await otaSetSell({ nos, places }); });
  }
  else if (a === 'otaAllTick') { CHN.ticked = new Set(); document.querySelectorAll('.ota_tk').forEach(x => { x.checked = el.checked; if (el.checked) CHN.ticked.add(x.value); }); }
  else if (a === 'otaStopPick') otaStopPick();
  else if (a === 'otaStopGo') { $('#modal').innerHTML = ''; run(() => otaStopAsk(d.w)); }
  else if (a === 'otaStopAsk') run(() => otaStopAsk(d.w));
  else if (a === 'otaStart') run(async () => { await op('otaStop', { on: false, where: d.w || 'all' }); toast('Selling again.'); await chLoad(); });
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
