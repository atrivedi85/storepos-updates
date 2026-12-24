// Hotel Desk: the "Hotel website" tab of the OTA page (owner, Dec 24 2026): the hotel's OWN website, beside OTA and walk-in.
// Loaded after channels.js and ota.js, so it shares their helpers. The frame calls webTab() for the page and webTabStart() after it is drawn (tab id 'web').
// Buttons here use data-wb="..." so no other click handler sees them. "What guests see" is chWeb() from channels.js, with its own Save buttons.
'use strict';
const WB = { data: null, color: '', touched: null };
const WB_COLORS = [['', 'Your colour'], ['#222222', 'Black'], ['#157a3f', 'Green']];

/* ---------- the link and the button: only this hotel's own address is in them ---------- */
function webBookLink(origin, slug) { const s = String(slug || ''); return /^[a-z0-9][a-z0-9-]*$/i.test(s) ? origin + '/hotel/book/' + s : ''; }
function webButtonCode(link, color) {
  if (!link) return '';
  const c = /^#[0-9a-f]{6}$/i.test(String(color || '')) ? color : '#1d4f91', n = parseInt(c.slice(1), 16);
  const ink = (n >> 16) * 299 + (n >> 8 & 255) * 587 + (n & 255) * 114 > 150000 ? '#000000' : '#ffffff';   // black words on a light colour
  return `<a href="${String(link).replace(/[&<>"']/g, x => '&#' + x.charCodeAt(0) + ';')}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 28px;background:${c};color:${ink};font-family:Arial,sans-serif;font-size:17px;font-weight:bold;text-decoration:none;border-radius:8px">Book now</a>`;
}

/* ---------- the page ---------- */
function webTab() {
  return `<div class="webtab"><div id="wbTop">${webTop()}</div><div id="wbSet">${webSet()}</div></div>`;
}
function webSet() {
  if (!CHN.web || !CHN.sell) return '';
  return `<h2 class="wbh">What guests see</h2><p class="hint">Your booking page: words, pictures, rates and offers. Press Save under the part you changed.</p><div class="wbset">${chWeb()}</div>`;
}
async function webTabStart() {
  await run(async () => {
    const seq = WB.seq = (WB.seq || 0) + 1;
    const [sell, ota] = await Promise.all([api('/sell'), api('/ota')]);
    const ari = await api('/ari?from=' + ota.bdate + '&days=7&list=web');
    if (seq !== WB.seq) return;
    CHN.sell = sell; CHN.ota = ota; WB.data = { ota, ari, slug: sell.slug };
    if (!CHN.web) chWebStart();
    webDraw(); const box = $('#wbSet'); if (box && !box.innerHTML) box.innerHTML = webSet();
  });
}
function webDraw() { const b = $('#wbTop'); if (b) b.innerHTML = webTop(); }

function webTop() {
  if (!WB.data) return '<div class="empty">Loading…</div>';
  const { ota: O, ari: G, slug } = WB.data, s = S.config.selling, on = !!s.enabled, stopped = !!(O.stop && O.stop.web);
  return webSwitch(on, s.mode) + webTonight(O, on, stopped) + webPrice(O, G) + webLink(slug, on);
}
function webSwitch(on, mode) {
  return `<div class="card wbsw ${on ? 'on' : 'off'}"><button type="button" class="wbtog" role="switch" aria-checked="${on}" data-wb="enable"><i></i><span>Take bookings on your website</span><b>${on ? 'ON' : 'OFF'}</b></button>
    ${on ? '<p class="hint">Guests can book on your website now.</p>' : '<p class="wboff">Your website booking is OFF. Guests cannot book until you turn it on.</p>'}
    <div class="wbrow"><span>When a guest books</span><div class="segc" role="group"><button type="button" data-wb="mode" data-m="instant" class="${mode !== 'request' ? 'on' : ''}" aria-pressed="${mode !== 'request'}">Confirm at once</button><button type="button" data-wb="mode" data-m="request" class="${mode === 'request' ? 'on' : ''}" aria-pressed="${mode === 'request'}">Ask first</button></div></div>
    ${mode === 'request' ? '<p class="hint">You accept or decline each one under Bookings, then Booking requests.</p>' : ''}</div>`;
}
function webTonight(O, on, stopped) {
  if (!O.types.length) return '<p class="hint">Add your rooms in Setup first.</p>';
  const card = t => {
    const n = t.web, set = t.open.web;
    return `<div class="card otanum"><div class="hint">${esc(t.name)} on your website tonight</div><b class="${on && n ? 'ok' : 'no'}">${!on ? 'Off' : !set ? 'Not sold' : n ? n + ' left' : 'Sold out'}</b><div class="hint">${!on ? (n ? 'Would show ' + n + ' when on' : '') : stopped ? 'You stopped website bookings for tonight.' : !set ? 'No room of this type is set for your website.' : ''}</div></div>`;
  };
  return `${stopped ? `<div class="otawarn">Website bookings are stopped for tonight (${esc(dshort(O.bdate))}). It ends by itself after the night audit.</div>` : ''}
  <div class="wbhead"><h2 class="wbh">Tonight</h2>${stopped ? '<button type="button" class="btn green" data-wb="start">Start again</button>' : '<button type="button" class="btn red" data-wb="stop">Stop website bookings today</button>'}</div>
  <div class="otacards">${O.types.map(card).join('')}</div>`;
}
const webPriceKind = m => m.amt ? (m.amt > 0 ? 'amt+' : 'amt-') : m.pct ? (m.pct > 0 ? 'pct+' : 'pct-') : 'same';
const webDay = d => WEEK[(new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7] + ' ' + Number(d.slice(8));
function webPrice(O, G) {
  const m = O.web || { pct: 0, amt: 0 }, k = webPriceKind(m), types = G.types.filter(t => t.total && t.otaRooms);
  const val = m.amt ? (Math.abs(m.amt) / 100).toFixed(2) : m.pct ? String(Math.abs(m.pct)) : '';
  const opt = (v, l) => `<option value="${v}" ${k === v ? 'selected' : ''}>${l}</option>`;
  const cell = t => r => { const out = r.stop || r.online <= 0;
    return `<td class="${out ? 'out' : ''}"><button type="button" data-wb="day" data-t="${esc(t.code)}" data-d="${r.d}" aria-label="${esc(t.name + ' ' + webDay(r.d))}"><b>$${money(r.otaRate)}</b><span>${out ? 'Sold out' : r.online + ' left'}</span>${r.otaTyped ? '<span>typed</span>' : ''}</button></td>`; };
  return `<div class="card otaprice"><div class="otapl"><b>Website price</b><div class="hint">The price guests pay on your website</div></div>
    <select id="wb_kind" aria-label="How the website price is worked out">${opt('same', 'Same as walk-in')}${opt('pct+', 'Walk-in plus percent')}${opt('pct-', 'Walk-in minus percent')}${opt('amt+', 'Walk-in plus dollars')}${opt('amt-', 'Walk-in minus dollars')}</select>
    <input id="wb_val" inputmode="decimal" aria-label="Amount" value="${esc(val)}" ${k === 'same' ? 'hidden' : ''}>
    <button type="button" class="btn blue" data-wb="price">Save price</button><div class="err" id="wb_perr"></div></div>
  ${types.length ? `<div class="card otagrid"><div class="wrap"><table class="arit otag"><tr><th>Next 7 days</th>${types[0].rows.map(r => `<th>${esc(webDay(r.d))}</th>`).join('')}</tr>${types.map(t => `<tr><th>${esc(t.name)}<span>Walk-in $${money(t.rows[0].walk)}</span></th>${t.rows.map(cell(t)).join('')}</tr>`).join('')}</table></div></div>` : ''}
  <p class="hint">Click a day to type a price for it. Changing it never changes your walk-in or OTA price.</p>`;
}
function webLink(slug, on) {
  const link = webBookLink(location.origin, slug), color = WB.color || ((S.config.selling.brand || {}).color) || '#1d4f91', code = webButtonCode(link, color);
  if (!link) return '<div class="card"><h2>Put it on your website</h2><p class="hint">Your booking link is not ready yet.</p></div>';
  return `<div class="card wbput"><h2>Put it on your website</h2><p class="hint">Send this to the person who makes your website.${on ? '' : ' The link works once you turn bookings on.'}</p>
    <label for="wb_link">Your booking link</label><div class="wbcopy"><input id="wb_link" readonly value="${esc(link)}"><button type="button" class="btn blue" data-wb="copy" data-from="wb_link">Copy</button><a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Open</a></div>
    <label for="wb_code">A "Book now" button for your website</label><div class="wbcopy"><textarea id="wb_code" readonly rows="4" spellcheck="false">${esc(code)}</textarea><button type="button" class="btn blue" data-wb="copy" data-from="wb_code">Copy</button></div>
    <div class="wbprev"><span class="hint">It looks like this:</span><span class="wbdemo">${code}</span><div class="segc" role="group" aria-label="Button colour">${WB_COLORS.map(([c, l]) => `<button type="button" data-wb="color" data-c="${c}" class="${WB.color === c ? 'on' : ''}" aria-pressed="${WB.color === c}">${l}</button>`).join('')}</div></div></div>`;
}

/* ---------- saving (only the top part is drawn again, so words typed under "What guests see" stay) ---------- */
async function webSave(patch) {
  await op('sellSave', { online: patch }); S = await api('/state');
  if (CHN.web) Object.assign(CHN.web.s, patch);
  const en = $('#w_en'), mode = $('#w_mode'), mk = $('#w_mk');   // the same settings, further down the page
  if (en && 'enabled' in patch) en.checked = patch.enabled; if (mode && patch.mode) mode.value = patch.mode; if (mk && 'webMarkup' in patch) mk.value = patch.webMarkup;
  toast('Saved'); await webTabStart();
}
async function webPriceSave() {
  const k = $('#wb_kind').value, n = Math.abs(parseFloat($('#wb_val').value.replace(/[^0-9.]/g, ''))), err = $('#wb_perr');
  if (k !== 'same' && !(n > 0)) { err.textContent = 'Type the amount.'; return; }
  const kind = k.startsWith('amt') ? 'amt' : 'pct', sign = k.endsWith('-') ? -1 : 1, value = k === 'same' ? 0 : sign * (kind === 'amt' ? Math.round(n * 100) : n);
  try { await op('otaPrice', { list: 'web', kind, value }); } catch (e) { err.textContent = e.message; return; }
  S = await api('/state'); const m = S.config.selling.webMarkup || 0; if (CHN.web) CHN.web.s.webMarkup = m; if ($('#w_mk')) $('#w_mk').value = m;
  toast('Saved'); await webTabStart();
}
function webDayBox(type, d) {
  const t = WB.data.ari.types.find(x => x.code === type), r = t && t.rows.find(x => x.d === d); if (!r) return;
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle thin">${esc(t.name)}, ${esc(dshort(d))}</div><p class="hint">Walk-in price $${money(r.walk)}. This is the price on your website for this one night.</p>
    <label>Website price<input id="wd_v" inputmode="decimal" value="${(r.otaRate / 100).toFixed(2)}"></label><div class="err" id="wd_err"></div>
    <div class="mfoot"><button type="button" class="btn" data-wb="close">Cancel</button>${r.otaTyped ? `<button type="button" class="btn" data-wb="dayClear" data-t="${esc(type)}" data-d="${d}">Back to normal</button>` : ''}<button type="button" class="btn blue" data-wb="daySave" data-t="${esc(type)}" data-d="${d}">Save</button></div></div></div>`;
}
async function webDaySet(type, d, clear) {
  const cents = clear ? 0 : toCents($('#wd_v').value);
  if (!clear && !(cents > 0)) { $('#wd_err').textContent = 'Type the price.'; return; }
  try { await op('ariBulk', { from: d, to: d, types: [type], days: [], plan: '@web', set: { rate: clear ? { mode: 'clear' } : { mode: 'set', value: cents } } }); }
  catch (e) { $('#wd_err').textContent = e.message; return; }
  $('#modal').innerHTML = ''; toast('Saved'); await webTabStart();
}
async function webCopy(id) {
  const el = $('#' + id); if (!el) return;
  try { await navigator.clipboard.writeText(el.value); toast('Copied'); }
  catch (e) { el.focus(); el.select(); toast(document.execCommand && document.execCommand('copy') ? 'Copied' : 'Press Ctrl and C to copy it.'); }
}

/* ---------- clicks, and the warning for unsaved "What guests see" ---------- */
const webDirty = () => !!(CHN.web && WB.touched === CHN.web && $('.wbset'));
document.addEventListener('click', e => {
  const el = e.target.closest('[data-wb]'); if (!el) return; const a = el.dataset.wb, d = el.dataset;
  if (a === 'enable') run(() => webSave({ enabled: el.getAttribute('aria-checked') !== 'true' }));
  else if (a === 'mode') { if (!el.classList.contains('on')) run(() => webSave({ mode: d.m })); }
  else if (a === 'stop') run(async () => {
    const yes = await askBox('Stop website bookings today?', `<p>Tonight (${esc(dshort(WB.data.ota.bdate))}) your website will show sold out.</p><p>Walk-ins, the front desk and your OTAs stay as they are. Bookings you already have stay. It ends by itself after tonight's night audit.</p>`, 'Stop website bookings');
    if (yes) { await op('otaStop', { on: true, where: 'web' }); toast('Website bookings are stopped for tonight.'); await webTabStart(); }
  });
  else if (a === 'start') run(async () => { await op('otaStop', { on: false, where: 'web' }); toast('Taking website bookings again.'); await webTabStart(); });
  else if (a === 'price') run(webPriceSave);
  else if (a === 'day') webDayBox(d.t, d.d);
  else if (a === 'daySave') run(() => webDaySet(d.t, d.d, false));
  else if (a === 'dayClear') run(() => webDaySet(d.t, d.d, true));
  else if (a === 'close') $('#modal').innerHTML = '';
  else if (a === 'copy') webCopy(d.from);
  else if (a === 'color') { WB.color = d.c; webDraw(); }
});
document.addEventListener('change', e => { if (e.target.id === 'wb_kind') $('#wb_val').hidden = e.target.value === 'same'; });
document.addEventListener('input', e => { if (e.target.closest && e.target.closest('.wbset')) WB.touched = CHN.web; });
// leaving the tab with words not saved: ask first (runs before the other click handlers)
document.addEventListener('click', e => {
  if (!e.target.closest) return;
  if (e.target.closest('.wbset [data-ca=rowAdd], .wbset [data-ca=rowDel]')) { WB.touched = CHN.web; return; }
  const away = e.target.closest('[data-ca=tab], header [data-act], header [data-ca]');
  if (!away || !webDirty() || away.dataset.tab === 'web') return;
  if (confirm('Your changes under "What guests see" are not saved. Leave without saving?')) { CHN.web = null; WB.touched = null; }
  else { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
window.addEventListener('beforeunload', e => { if (webDirty()) { e.preventDefault(); e.returnValue = ''; } });
