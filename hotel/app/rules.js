// Hotel Desk: the settings pages added in Nov 2026 (Front Desk Rules, Night Audit, Pricing, Money, Housekeeping, Guests, People, Online selling),
// the Change History page, the "My PIN" panel and the pop-up that asks for a PIN / a reason / a "yes" when a rule needs it.
// Loaded after app.js, so it shares S, api, op, run, esc, money, toast, $, view, refresh, render. Every button here uses data-ru="..." (never data-act).
// The pages are drawn from the schema the server sends (GET /rules), so a new setting on the server appears here without changing this file.
'use strict';
const RU = { data: null, id: '', draft: null, err: '', hist: null, extra: null };
const RU_ICONS = { stay: ['\u{1F4C5}', '#007aff'], arrive: ['\u{1F6AC}', '#34c759'], fees: ['\u{1F4B5}', '#ff9500'], cancel: ['\u{1F6AB}', '#ff3b30'], checkin: ['\u{2705}', '#30b0c7'], audit: ['\u{1F319}', '#5856d6'], budget: ['\u{1F4C8}', '#af52de'], pricing: ['\u{1F4B2}', '#34c759'], roomx: ['\u{1F6CF}️', '#ff9500'], taxrules: ['\u{1F9FE}', '#8e8e93'], billing: ['\u{1F3E2}', '#007aff'], cashier: ['\u{1F510}', '#ff3b30'], reasons: ['\u{1F4DD}', '#a2845e'], currency: ['\u{1F4B1}', '#32ade6'], hkrules: ['\u{1F9F9}', '#30b0c7'], guestinfo: ['\u{2139}️', '#007aff'], messages: ['\u{2709}️', '#5856d6'], privacy: ['\u{1F512}', '#636366'], modules: ['\u{1F39B}️', '#8e8e93'], profile: ['\u{1F310}', '#34c759'], history: ['\u{1F55B}', '#636366'] };
const RU_GROUP_ORDER = ['Hotel Settings', 'Front Desk Rules', 'Night Audit', 'Pricing', 'Money', 'Housekeeping', 'Guests', 'People', 'Online selling'];
// Retired settings (crib / rollaway fee, keep a late-arrival booking): no hotel uses them, so the page does not draw them
// unless this hotel's saved value is in use. They are NOT removed from the draft, so Save sends their saved value back unchanged.
// To bring one back for everybody, delete its line here.
const RU_RETIRED = { rollawayFee: v => v > 0, cribFee: v => v > 0, holdLate: v => !!v };
const ruShown = (f, v) => !RU_RETIRED[f.k] || RU_RETIRED[f.k](v);
const ruMeta = () => (S && S.rulesMeta) || [];
const ruIs = id => ruMeta().some(m => m.id === id);
const ruName = id => (ruMeta().find(m => m.id === id) || {}).name || id;
const ruDollars = c => ((c || 0) / 100).toFixed(2);
const ruDays = [['0', 'Sun'], ['1', 'Mon'], ['2', 'Tue'], ['3', 'Wed'], ['4', 'Thu'], ['5', 'Fri'], ['6', 'Sat']];

/* ---------- the Setup home: links for the new pages, merged into the groups ---------- */
function ruHomeLinks(group) { return ruMeta().filter(m => m.group === group).map(m => `<a href="#" data-act="setupTab" data-tab="${m.id}">${esc(m.name)}</a>`).join(''); }
function ruHomeGroups() { return RU_GROUP_ORDER.filter(g => !['Hotel Settings', 'Money', 'Housekeeping', 'People', 'Online selling'].includes(g) && ruMeta().some(m => m.group === g)); }

/* ---------- drawing a page ---------- */
function ruSetup(id) {
  setTimeout(() => ruOpen(id), 0);
  return `<p class="backl"><a href="#" data-act="setupHome">‹ Setup</a></p><h1>${esc(ruName(id))}</h1><div id="ruBox" class="ruform"><p class="hint">Loading…</p></div>`;
}
async function ruOpen(id) {
  if (RU.id !== id) { RU.id = id; RU.draft = null; RU.err = ''; RU.hist = null; RU.extra = null; }
  await run(async () => {
    if (id === 'history') { RU.hist = await api('/setlog' + (RU.histQ || '')); }
    else {
      RU.data = await api('/rules'); const p = RU.data.pages.find(x => x.id === id); if (!p) return;
      RU.draft = JSON.parse(JSON.stringify(RU.data.values[id] || {}));
      if (id === 'budget') RU.extra = await api('/budget?month=' + ((RU.month) || S.config.bdate.slice(0, 7)));
      if (id === 'hkrules') RU.extra = await api('/hkstats');
    }
    ruDraw();
  });
}
function ruDraw() {
  const box = $('#ruBox'); if (!box || RU.id !== view.setup) return;
  if (RU.id === 'history') { box.innerHTML = ruHistory(); return; }
  const p = RU.data.pages.find(x => x.id === RU.id); if (!p) return;
  const rows = p.bytype ? RU.data.types.map(t => ruTypeCard(p, t)).join('') : `<div class="rugroup">${p.fields.filter(f => ruShown(f, RU.draft[f.k])).map(f => ruField(f, RU.draft[f.k], 'k:' + f.k)).join('')}</div>`;
  box.innerHTML = `${p.intro ? `<p class="hint ruintro">${esc(p.intro)}</p>` : ''}${RU.id === 'audit' && S.auditHeld ? `<div class="infoban">The automatic night audit is waiting since ${esc(S.auditHeld.bdate)}: ${esc((S.auditHeld.blockers || []).map(b => b.label).join('; '))}.</div>` : ''}${rows}
    <div class="err" id="ruErr" role="alert">${esc(RU.err)}</div><div class="rubar"><button class="btn green" data-ru="save">Save</button></div>${ruExtra(p)}`;
}
function ruTypeCard(p, t) {
  const v = (RU.draft || {})[t.code] || {};
  return `<h3 class="rutype">${esc(t.name)} <span class="hint">(${esc(t.code)})</span></h3><div class="rugroup">${p.fields.map(f => ruField(f, f.k in v ? v[f.k] : f.def, 't:' + t.code + ':' + f.k)).join('')}</div>`;
}
// One row: the label and help on the left, the control on the right. `path` says where the value goes back to ("k:name", or "t:TYPE:name" on the room type page).
function ruField(f, v, path) {
  const help = f.help ? `<span class="ruhelp">${esc(f.help)}</span>` : '';
  if (f.t === 'list') return `<div class="rulist"><div class="rulabel">${esc(f.label)}${help}</div>${ruList(f, v || [], path)}</div>`;
  if (f.t === 'multi') return `<div class="rulist"><div class="rulabel">${esc(f.label)}${help}</div><div class="ruchecks">${f.opts.map(o => `<label class="chk"><input type="checkbox" data-p="${esc(path)}" data-m="${esc(o[0])}" ${(v || []).includes(o[0]) ? 'checked' : ''}>${esc(o[1])}</label>`).join('')}</div></div>`;
  if (f.t === 'taxes') return `<div class="rulist"><div class="rulabel">${esc(f.label)}${help}</div>${ruTaxes(path, v || [])}</div>`;
  if (f.t === 'days') return `<div class="rulist"><div class="rulabel">${esc(f.label)}${help}</div>${ruDaysBox(path, v || [])}</div>`;
  return `<label class="rurow ${f.t === 'area' ? 'wide' : ''}"><span class="rulabel">${esc(f.label)}${help}</span>${ruControl(f, v, path)}</label>`;
}
function ruControl(f, v, path, inList) {
  const a = `data-p="${esc(path)}"`;
  switch (f.t) {
    case 'bool': return `<input type="checkbox" class="sw" ${a} ${v ? 'checked' : ''}>`;
    case 'int': return `<input ${a} inputmode="numeric" value="${esc(v)}"${f.unit ? ` placeholder="${esc(f.unit)}"` : ''}>`;
    case 'money': return `<input ${a} inputmode="decimal" value="${ruDollars(v)}">`;
    case 'pct': case 'rate': return `<input ${a} inputmode="decimal" value="${esc(v)}">`;
    case 'select': return `<select ${a}>${f.opts.map(o => `<option value="${esc(o[0])}" ${String(v) === String(o[0]) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
    case 'text': return `<input ${a} value="${esc(v)}" maxlength="${f.max || 100}">`;
    case 'area': return `<textarea ${a} rows="3" maxlength="${f.max || 500}">${esc(v)}</textarea>`;
    case 'time': return `<input type="time" ${a} value="${esc(v)}">`;
    case 'month': return `<input type="month" ${a} value="${esc(v)}">`;
    case 'type': return `<select ${a}><option value="*" ${v === '*' || !v ? 'selected' : ''}>All room types</option>${RU.data.types.map(t => `<option value="${esc(t.code)}" ${v === t.code ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`;
    case 'taxes': return ruTaxes(path, v || []);
    case 'days': return ruDaysBox(path, v || []);
    case 'multi': return `<span class="ruchecks">${f.opts.map(o => `<label class="chk"><input type="checkbox" ${a} data-m="${esc(o[0])}" ${(v || []).includes(o[0]) ? 'checked' : ''}>${esc(o[1])}</label>`).join('')}</span>`;
  }
  return '';
}
const ruTaxes = (path, v) => `<span class="ruchecks">${RU.data.taxes.map(t => `<label class="chk"><input type="checkbox" data-p="${esc(path)}" data-m="${esc(t.code)}" ${v.includes(t.code) ? 'checked' : ''}>${esc(t.name)}</label>`).join('')}<span class="hint">${v.length ? '' : 'Nothing ticked means all taxes.'}</span></span>`;
const ruDaysBox = (path, v) => `<span class="ruchecks">${ruDays.map(d => `<label class="chk"><input type="checkbox" data-p="${esc(path)}" data-m="${d[0]}" ${!v.length || v.map(String).includes(d[0]) ? 'checked' : ''}>${d[1]}</label>`).join('')}</span>`;
function ruList(f, rows, path) {
  const cols = f.cols;
  return `<div class="wrap"><table class="rutable"><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join('')}<th></th></tr>${rows.map((r, i) => `<tr>${cols.map(c => `<td>${ruCell(c, r[c.k], path + ':' + i + ':' + c.k)}</td>`).join('')}<td><button type="button" class="btn sm" data-ru="del" data-path="${esc(path)}" data-i="${i}" aria-label="Remove line">Remove</button></td></tr>`).join('')}</table></div>
    ${rows.length < (f.max || 50) ? `<button type="button" class="btn sm" data-ru="add" data-path="${esc(path)}">Add a line</button>` : ''}`;
}
const ruCell = (c, v, path) => c.t === 'bool' ? `<input type="checkbox" class="sw" data-p="${esc(path)}" ${v ? 'checked' : ''}>` : ruControl(c, v, path, true);

/* ---------- reading the screen back into the draft ---------- */
function ruSet(path, el) {
  const p = RU.data.pages.find(x => x.id === RU.id), bits = path.split(':'); let target, key, f;
  if (bits[0] === 't') { const t = bits[1]; RU.draft[t] = RU.draft[t] || {}; target = RU.draft[t]; key = bits[2]; f = p.fields.find(x => x.k === key); if (bits.length > 3) { target = (target[key] = target[key] || [])[+bits[3]]; key = bits[4]; f = f.cols.find(x => x.k === key); } }
  else { key = bits[1]; target = RU.draft; f = p.fields.find(x => x.k === key); if (bits.length > 2) { target = (RU.draft[key] = RU.draft[key] || [])[+bits[2]]; key = bits[3]; f = f.cols.find(x => x.k === key); } }
  if (!target || !f) return;
  if (el.dataset.m != null) { const set = new Set(f.t === 'days' ? (target[key] && target[key].length ? target[key].map(String) : ruDays.map(d => d[0])) : (target[key] || [])); el.checked ? set.add(el.dataset.m) : set.delete(el.dataset.m); target[key] = f.t === 'days' ? [...set].map(Number) : [...set]; return; }
  target[key] = f.t === 'bool' ? el.checked : f.t === 'money' ? (el.value.trim() === '' ? 0 : toCents(el.value)) : el.value;
}
function ruRead() { document.querySelectorAll('#ruBox [data-p]').forEach(el => ruSet(el.dataset.p, el)); }
function ruPathParts(path) { const b = path.split(':'); return b[0] === 't' ? { code: b[1], key: b[2] } : { key: b[1] }; }

/* ---------- extras on a few pages ---------- */
function ruExtra(p) {
  if (p.id === 'cashier') return ruPinPanel();
  if (p.id === 'budget' && RU.extra) return ruBudgetView(RU.extra);
  if (p.id === 'hkrules' && RU.extra) { const x = RU.extra; return `<h2 class="rusec">Last 30 days</h2><div class="rugroup"><div class="rurow"><span class="rulabel">Inspection pass rate</span><b>${x.passRate == null ? 'No inspections yet' : x.passRate + '% (' + x.pass + ' passed, ' + x.fail + ' sent back)'}</b></div><div class="rurow"><span class="rulabel">Rooms where the desk and housekeeping disagreed</span><b>${x.cases}</b></div></div>`; }
  return '';
}
function ruBudgetView(b) {
  const v = b.variance, pc = x => x ? (x.diff >= 0 ? '+' : '') + x.pct + '%' : '';
  return `<h2 class="rusec">Budget compared with what happened</h2><label class="rurow"><span class="rulabel">Month</span><input type="month" id="ruMonth" value="${esc(b.month)}"></label>${b.budget ? `<div class="wrap"><table><tr><th></th><th class="num">Budget</th><th class="num">Actual</th><th class="num">Difference</th></tr>
    <tr><td>Room revenue</td><td class="num">${money(b.budget.roomRev)}</td><td class="num">${money(b.actual.roomRev)}</td><td class="num">${pc(v.roomRev)}</td></tr><tr><td>Occupancy %</td><td class="num">${b.budget.occ}</td><td class="num">${b.actual.occ}</td><td class="num">${pc(v.occ)}</td></tr>
    <tr><td>ADR</td><td class="num">${money(b.budget.adr)}</td><td class="num">${money(b.actual.adr)}</td><td class="num">${pc(v.adr)}</td></tr><tr><td>RevPAR</td><td class="num">${money(b.budget.revpar)}</td><td class="num">${money(b.actual.revpar)}</td><td class="num">${pc(v.revpar)}</td></tr></table></div>` : '<p class="hint">No budget is entered for this month.</p>'}`;
}
function ruPinPanel() {
  const pins = RU.data.pins || [];
  return `<h2 class="rusec">My PIN</h2><div class="rugroup"><label class="rurow"><span class="rulabel">Set or change my PIN<span class="ruhelp">4 to 8 digits. It is stored scrambled and never shown. A manager's PIN can approve what a desk login cannot do alone.</span></span><input id="ruPin" type="password" inputmode="numeric" maxlength="8" autocomplete="off"></label></div>
    <div class="rubar"><button class="btn blue" data-ru="pinSet">Save my PIN</button></div><div class="err" id="ruPinErr"></div>
    ${pins.length ? `<h2 class="rusec">Logins with a PIN</h2><div class="wrap"><table><tr><th>Name</th><th>Role</th><th></th></tr>${pins.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.role)}</td><td><button class="btn sm" data-ru="pinReset" data-email="${esc(x.email)}">Clear PIN</button></td></tr>`).join('')}</table></div>` : ''}`;
}
function ruHistory() {
  const L = RU.hist.rows, q = RU.histF || {};
  return `<p class="hint">Every change to a setting: who, when, and what it was before and after. Newest first.</p><div class="rugroup"><label class="rurow"><span class="rulabel">Person</span><input id="hf_user" value="${esc(q.user || '')}"></label><label class="rurow"><span class="rulabel">Page or area</span><input id="hf_area" value="${esc(q.area || '')}"></label>
    <label class="rurow"><span class="rulabel">From</span><input type="date" id="hf_from" value="${esc(q.from || '')}"></label><label class="rurow"><span class="rulabel">To</span><input type="date" id="hf_to" value="${esc(q.to || '')}"></label></div>
    <div class="rubar"><button class="btn blue" data-ru="histGo">Show</button></div>
    <div class="wrap"><table class="rutable"><tr><th>When</th><th>Who</th><th>Where</th><th>Setting</th><th>Was</th><th>Now</th></tr>${L.map(x => `<tr><td>${esc(stamp(x.at))}</td><td>${esc(x.user)}<div class="hint">${esc(x.role)}</div></td><td>${esc(x.area)}</td><td>${esc(x.key)}</td><td class="ruold">${esc(x.old)}</td><td class="runew">${esc(x.new)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No changes found.</td></tr>'}</table></div>`;
}

/* ---------- buttons ---------- */
async function ruSave() {
  ruRead(); RU.err = ''; const p = RU.data.pages.find(x => x.id === RU.id);
  await run(async () => {
    try { const vals = p.bytype ? RU.draft : RU.draft; await op('rulesSave', { page: RU.id, values: vals }); } catch (e) { if (e.cancelled) return; RU.err = e.message; const el = $('#ruErr'); if (el) el.textContent = e.message; return; }
    await refresh(); await ruOpen(RU.id); toast('Saved.');
  });
}
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-ru]'); if (!el) return; e.preventDefault(); const a = el.dataset.ru;
  if (a === 'save') return ruSave();
  if (a === 'add' || a === 'del') {
    ruRead(); const { key, code } = ruPathParts(el.dataset.path), p = RU.data.pages.find(x => x.id === RU.id), f = p.fields.find(x => x.k === key), tgt = code ? (RU.draft[code] = RU.draft[code] || {}) : RU.draft; tgt[key] = tgt[key] || [];
    if (a === 'del') tgt[key].splice(+el.dataset.i, 1); else { const row = {}; for (const c of f.cols) row[c.k] = c.t === 'bool' ? (c.k === 'active') : c.t === 'select' ? c.opts[0][0] : c.t === 'type' ? '*' : c.t === 'multi' || c.t === 'taxes' || c.t === 'days' ? [] : c.t === 'int' ? (c.min || 0) : c.t === 'pct' || c.t === 'money' || c.t === 'rate' ? 0 : ''; tgt[key].push(row); }
    return ruDraw();
  }
  if (a === 'pinSet') return run(async () => { const er = $('#ruPinErr'); try { await op('pinSet', { pin: $('#ruPin').value.trim() }); $('#ruPin').value = ''; toast('Your PIN is saved.'); await ruOpen(RU.id); } catch (x) { if (!x.cancelled && er) er.textContent = x.message; } });
  if (a === 'pinReset') { if (!confirm('Clear this PIN? The person must set a new one.')) return; return run(async () => { await op('pinReset', { email: el.dataset.email }); await ruOpen(RU.id); toast('PIN cleared.'); }); }
  if (a === 'histGo') { const g = id => $('#' + id).value.trim(), q = { user: g('hf_user'), area: g('hf_area'), from: g('hf_from'), to: g('hf_to') }; RU.histF = q; RU.histQ = '?' + Object.entries(q).filter(([, v]) => v).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&'); return ruOpen('history'); }
});
document.addEventListener('change', async e => {
  if (e.target.id === 'ruMonth') { RU.month = e.target.value; RU.extra = await api('/budget?month=' + RU.month); ruRead(); ruDraw(); }
});

/* ---------- the pop-up that asks (a "yes", a manager PIN, a reason, a pick from the list) ---------- */
// The server answers a rule with { error, need: { key, mgr, reason, pin, own, choices } }. op() (in app.js) calls this, then sends the same request again with the answers.
function ruAsk(need, message) {
  return new Promise(resolve => {
    const own = need.own, mgrPin = !own && need.pin, layer = document.createElement('div');
    const close = v => { layer.remove(); resolve(v); };
    const lines = String(message || '').split('\n').map(s => `<div>${esc(s)}</div>`).join('');
    layer.innerHTML = `<div class="mback" style="z-index:60"><div class="mbox sm"><div class="mtitle thin">${own ? 'Your PIN' : need.choices ? 'Pick a reason' : 'Please confirm'}</div><div class="ruask">${lines}</div>
      <div class="grid">${need.choices ? `<label class="c12">Reason<select id="ak_code">${need.choices.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>` : ''}
      ${need.reason ? '<label class="c12">Why<input id="ak_why" maxlength="150" autocomplete="off"></label>' : ''}
      ${own ? '<label class="c12">Your PIN<input id="ak_pin" type="password" inputmode="numeric" maxlength="8" autocomplete="off"></label>' : ''}
      ${mgrPin ? '<label class="c12">Manager PIN<input id="ak_mpin" type="password" inputmode="numeric" maxlength="8" autocomplete="off"></label>' : ''}</div>
      <div class="err" id="ak_err"></div><div class="mfoot"><button class="btn" id="ak_no">Cancel</button>${need.stop ? '' : '<button class="btn green" id="ak_yes">' + (own || mgrPin ? 'Continue' : 'Yes, go ahead') + '</button>'}</div></div></div>`;
    $('#modal').appendChild(layer); const first = $('#ak_pin') || $('#ak_mpin') || $('#ak_why') || $('#ak_code'); if (first) first.focus();
    $('#ak_no').onclick = () => close(null);
    const yes = $('#ak_yes'); if (yes) yes.onclick = () => {
      const out = {}; if (need.key && !String(need.key).startsWith('reason:') && need.key !== 'approve') out.ok = need.key;
      if ($('#ak_code')) out.reasonCode = $('#ak_code').value; if ($('#ak_why')) { out.why = $('#ak_why').value.trim(); if (!out.why) return ($('#ak_err').textContent = 'Type the reason.'); }
      if ($('#ak_pin')) { out.pin = $('#ak_pin').value.trim(); if (!out.pin) return ($('#ak_err').textContent = 'Type your PIN.'); }
      if ($('#ak_mpin')) { out.mpin = $('#ak_mpin').value.trim(); if (!out.mpin) return ($('#ak_err').textContent = 'Type a manager PIN.'); }
      close(out);
    };
  });
}
