// Hotel Desk: UniFi guest Wi-Fi (owner, Dec 4). Setup > UniFi Wi-Fi (owner / manager), the Wi-Fi code on the reservation, and the code
// on the printed registration card and folio. Server side: cloud/src/hotel-unifi.js. Loaded after app.js.
'use strict';
const UFI = { d: null, consoles: null, busy: false };
function ufSetup() { setTimeout(ufLoad, 0); return '<p class="backl"><a href="#" data-act="setupHome">‹ Setup</a></p><h1>UniFi Wi-Fi</h1><div id="ufBox"><div class="hint">Loading…</div></div>'; }
async function ufLoad() { await run(async () => { UFI.d = await api('/unifi'); ufDraw(); }); }
function ufDraw() {
  const b = $('#ufBox'); if (!b || !UFI.d) return; const u = UFI.d.unifi, slug = UFI.d.slug || '', portal = location.origin + '/hotel/wifi/' + slug;
  const picked = u.console && u.site ? `<b>${esc(u.consoleName || u.console)}</b> · site <b>${esc(u.siteName || u.site)}</b>` : '<i>not picked yet</i>';
  b.innerHTML = `<div class="card"><h2>1. Connect to UniFi</h2>
    <p class="hint">Make an API key at <b>unifi.ui.com</b> → <b>API</b> (left menu) → <b>Create API Key</b>. Copy it and paste it here. It is kept only in Hotel Desk and is never shown again.</p>
    <div class="grid"><label class="c8">API key ${u.hasKey ? `<span class="badge g">saved, ends in ${esc(u.keyEnd)}</span>` : ''}<input id="uf_key" type="password" autocomplete="off" placeholder="${u.hasKey ? 'Paste a new key only to replace it' : 'Paste the API key'}"></label>
    <div class="c4" style="align-self:end"><button type="button" class="btn blue" data-uf="test">${u.hasKey ? 'Test and pick the site' : 'Save key and test'}</button></div></div>
    <p>UniFi site: ${picked}</p><div id="ufSites">${ufSitesHtml(u)}</div><div class="err" id="ufErr"></div></div>
    <div class="card"><h2>2. How guests get on the Wi-Fi</h2>
    <label class="chk"><input type="checkbox" id="uf_on" ${u.on ? 'checked' : ''}> Turn on UniFi Wi-Fi for this hotel</label>
    <label class="chk"><input type="checkbox" id="uf_auto" ${u.autoCode ? 'checked' : ''}> Make a Wi-Fi code at every check-in (printed on the registration card and folio; it stops working at check-out)</label>
    <label class="chk"><input type="checkbox" id="uf_portal" ${u.portal ? 'checked' : ''}> Guests can also sign in with their room number and last name</label>
    <div class="grid"><label class="c4">Devices per room<input id="uf_dev" type="number" min="1" max="10" value="${esc(u.devices)}"></label><label class="c4">Speed limit per device (Kbps, 0 = UniFi's own)<input id="uf_kbps" type="number" min="0" value="${esc(u.kbps)}"></label></div>
    <div class="mfoot"><button type="button" class="btn green" data-uf="save">Save</button></div></div>
    <div class="card"><h2>3. Room number + last name on UniFi's own sign-in page (UniFi 11.1 or newer)</h2>
    <p class="hint">Keeps the password and the Wi-Fi codes. In UniFi: the guest Wi-Fi → <b>Edit Landing Page</b> → tick <b>External Authorization</b> → fields <b>Last Name</b> and <b>Room Number</b> → <b>Send Submission To</b>:</p>
    <p><input readonly value="${esc(location.origin + '/hotel/wifiauth/' + slug)}" style="width:100%" onclick="this.select()"></p>
    <p><button type="button" class="btn sm" data-uf="log">Show what UniFi sent</button></p><pre id="ufLog" class="uflog" hidden></pre></div>
    <div class="card"><h2>4. Or: Hotel Desk's own sign-in page (replaces UniFi's page)</h2>
    <p class="hint">Only if you ticked the room number sign-in above. In UniFi: <b>Settings → Hotspot</b> (or Insights → Hotspot) on the guest Wi-Fi: choose <b>External Portal Server</b> and put this address. Add <b>trivedipos.com</b> to the allowed sites before sign-in (Pre-Authorization Allowances).</p>
    <p><input readonly value="${esc(portal)}" style="width:100%" onclick="this.select()"></p>
    <p class="hint">Two hotels on the same Wi-Fi (Evansville and North): put both in one address, with a + between them, for example <b>${esc(location.origin)}/hotel/wifi/evansville-inn-suites+onelife-studio-suites-north</b>. The page then asks the guest which hotel.</p>
    <p class="hint">Keep the old Wi-Fi password working until this is tested with a real guest phone.</p></div>`;
}
function ufSitesHtml(u) {
  if (!UFI.consoles) return '';
  return UFI.consoles.map(c => `<div class="ufc"><b>${esc(c.consoleName)}</b>${c.error ? ` <span class="err">${esc(c.error)}</span>` : ''}${c.sites.map(s => ` <button type="button" class="btn sm ${u.console === c.console && u.site === s.id ? 'green' : ''}" data-uf="pick" data-c="${esc(c.console)}" data-cn="${esc(c.consoleName)}" data-s="${esc(s.id)}" data-sn="${esc(s.name)}">Use ${esc(s.name)}</button>`).join('')}</div>`).join('');
}
async function ufTest() {
  const k = ($('#uf_key') || {}).value || ''; $('#ufErr').textContent = '';
  if (k.trim()) UFI.d.unifi = (await api('/unifi/save', { key: k.trim() })).unifi;
  if (!UFI.d.unifi.hasKey) { $('#ufErr').textContent = 'Paste the API key first.'; return; }
  $('#ufSites').innerHTML = '<div class="hint">Asking UniFi… (up to 30 seconds)</div>';
  const j = await api('/unifi/test', {}); if (!j.ok) { $('#ufSites').innerHTML = ''; $('#ufErr').textContent = j.error; return; }
  UFI.consoles = j.consoles; ufDraw(); if (!j.consoles.length) $('#ufErr').textContent = 'This key does not see any UniFi console. Make the key with the UniFi account that owns the hotel.';
}
async function ufSave(extra) {
  const g = id => $(id), body = { on: g('#uf_on').checked, autoCode: g('#uf_auto').checked, portal: g('#uf_portal').checked, devices: g('#uf_dev').value, kbps: g('#uf_kbps').value, ...(extra || {}) };
  const k = (g('#uf_key') || {}).value || ''; if (k.trim()) body.key = k.trim();
  UFI.d.unifi = (await api('/unifi/save', body)).unifi; ufDraw(); toast('Saved.');
}
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-uf]'); if (!el) return; e.preventDefault(); const a = el.dataset.uf;
  if (a === 'test') return run(ufTest);
  if (a === 'save') return run(() => ufSave());
  if (a === 'log') return run(async () => { const j = await api('/unifi/authlog'), el = $('#ufLog'); el.hidden = false; el.textContent = j.log.length ? JSON.stringify(j.log.slice().reverse(), null, 1) : 'Nothing has come from UniFi yet. Press Test in UniFi\'s External Authorization, then click this again.'; });
  if (a === 'pick') return run(() => ufSave({ console: el.dataset.c, consoleName: el.dataset.cn, site: el.dataset.s, siteName: el.dataset.sn }));
  if (a === 'code' || a === 'again') return run(async () => {
    const id = +el.dataset.id; el.disabled = true; const j = await api('/unifi/code', { res: id, again: a === 'again' }); el.disabled = false;
    if (!j.ok) return toast(j.error, true); toast('Wi-Fi code: ' + j.wifi.code); if (typeof refresh === 'function') await refresh();
    if (ED && ED.r && ED.r.id === id) { ED.r.wifi = j.wifi; const w = $('#wifiLine'); if (w) w.outerHTML = wifiLine(ED.r); }
  });
});
// the line on the reservation (Guest Info): the code, or a button to make one
const wifiOn = () => !!(S && S.config && S.config.wifiOn);
// a code ends on the check-out day it was made for; after the stay is extended it is old until Hotel Desk makes a new one
const wifiOld = r => { const w = r && r.wifi; return !!(w && r.status === 'inhouse' && w.until && w.until < ((S && S.config && S.config.bdate) || '')); };
const wifiTill = r => { const u = r.wifi.until; return u && u < r.depart ? 'until ' + (+u.slice(5, 7)) + '/' + (+u.slice(8, 10)) : 'until check-out'; };
function wifiLine(r) {
  if (!r || !r.id || !(wifiOn() || (r.wifi && r.wifi.code))) return '';
  const w = r.wifi && r.wifi.code && !r.wifi.removed ? r.wifi : null;
  return `<div id="wifiLine" class="wifiline">📶 Wi-Fi code: ${w ? (wifiOld(r) ? `<s class="hint">${esc(w.code)}</s> <b style="color:#b42318">Expired</b> ` : `<b class="wificode">${esc(w.code)}</b> <span class="hint">(${w.devices || ''} devices, ${wifiTill(r)})</span> `) + (r.status === 'inhouse' ? `<button type="button" class="btn sm" data-uf="again" data-id="${r.id}">New code</button>` : '') : r.status === 'inhouse' ? `<button type="button" class="btn sm blue" data-uf="code" data-id="${r.id}">Make Wi-Fi code</button>` : '<span class="hint">made at check-in</span>'}</div>`;
}
// printed: one plain line for the registration card and the folio
const wifiPrint = r => r && r.wifi && r.wifi.code && !r.wifi.removed && !wifiOld(r) ? `<div class="wifiprint" style="margin:8px 0;padding:6px 10px;border:1px dashed #888;font-size:12pt">Wi-Fi: connect to the guest Wi-Fi, then enter code <b style="font-size:14pt;letter-spacing:1px">${esc(r.wifi.code)}</b> (works ${wifiTill(r)}).</div>` : '';
