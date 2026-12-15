/* Home: the date, the time and today's weather next to the hotel name (owner, Dec 14 2026).
   The server answers GET /weather (cloud/src/hotel-weather.js: National Weather Service forecast for the hotel's own address).
   The pictures below are our own drawings. The clock ticks by itself once a minute without drawing the screen again. */
let WX = null, WXat = 0, WXbusy = false, WXfor = '';
const WX_IC = (() => {
  const sun = '<circle cx="12" cy="12" r="4.2" fill="#fbbf24"/><g stroke="#f59e0b" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/></g>';
  const moon = '<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z" fill="#c7d2fe" stroke="#818cf8" stroke-width="1.2" stroke-linejoin="round"/>';
  const cloud = (y, f) => `<path d="M7 ${y + 8}h10.2a3.8 3.8 0 0 0 .5-7.6 5.6 5.6 0 0 0-10.8 1.3A3.2 3.2 0 0 0 7 ${y + 8}z" fill="${f || '#e5e9f2'}" stroke="#94a3b8" stroke-width="1.2" stroke-linejoin="round"/>`;
  const smallSun = '<circle cx="7.5" cy="7.5" r="3.2" fill="#fbbf24"/><g stroke="#f59e0b" stroke-width="1.5" stroke-linecap="round"><path d="M7.5 1.6v1.6M1.6 7.5h1.6M3.3 3.3l1.2 1.2M11.7 3.3l-1.2 1.2"/></g>';
  const smallMoon = '<path d="M11.5 8.3A5 5 0 0 1 5.6 2.5a5 5 0 1 0 5.9 5.8z" fill="#c7d2fe" stroke="#818cf8" stroke-width="1"/>';
  const drops = '<g stroke="#3b82f6" stroke-width="1.8" stroke-linecap="round"><path d="M9 18.5l-1 2.6M13 18.5l-1 2.6M17 18.5l-1 2.6"/></g>';
  const flakes = '<g fill="#60a5fa"><circle cx="8.5" cy="19.8" r="1.1"/><circle cx="12.5" cy="21.3" r="1.1"/><circle cx="16.5" cy="19.8" r="1.1"/></g>';
  const bolt = '<path d="M12.8 16.6l-2.6 3.5h2.4l-1 3 3.3-4.3h-2.4z" fill="#f59e0b" stroke="#d97706" stroke-width=".6" stroke-linejoin="round"/>';
  const lines = y => `<g stroke="#94a3b8" stroke-width="1.8" stroke-linecap="round"><path d="M4 ${y}h13M7 ${y + 3.6}h13M4 ${y + 7.2}h10"/></g>`;
  const wrap = x => `<svg class="wxic" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">${x}</svg>`;
  return { sunny: wrap(sun), night: wrap(moon), partly: wrap(smallSun + cloud(8)), partlynight: wrap(smallMoon + cloud(8)), cloudy: wrap(cloud(5, '#dbe1ec')), rain: wrap(cloud(2, '#cbd5e1') + drops),
    snow: wrap(cloud(2) + flakes), storm: wrap(cloud(1, '#b8c2d3') + bolt), fog: wrap(lines(7)), wind: wrap('<g fill="none" stroke="#64748b" stroke-width="1.8" stroke-linecap="round"><path d="M3 9h10.5a2.5 2.5 0 1 0-2.4-3.2M3 13h15a2.6 2.6 0 1 1-2.5 3.4M3 17h7"/></g>') };
})();
function wxClock() {   // "Mon, Dec 14 · 11:45 PM" in the hotel's own time zone
  const o = S && S.tz ? { timeZone: S.tz } : {}, d = new Date();
  try { return d.toLocaleDateString('en-US', { ...o, weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString('en-US', { ...o, hour: 'numeric', minute: '2-digit' }); }
  catch (e) { return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
}
function wxLoad() {
  const who = S.config.name; if (WXfor !== who) { WX = null; WXat = 0; WXfor = who; }
  if (WXbusy || Date.now() - WXat < 10 * 60e3) return; WXbusy = true;
  api('/weather').then(r => { WX = r; }, () => { WX = WX || { ok: false, why: 'down' }; }).then(() => { WXbusy = false; WXat = Date.now(); const el = document.getElementById('wxNow'); if (el) el.outerHTML = wxNow(); });
}
function wxNow() {
  if (!WX) return '<span id="wxNow" class="wxnow"></span>';
  if (!WX.ok) return `<span id="wxNow" class="wxnow wxoff">${WX.why === 'address' ? (boss() ? '<a href="#" data-act="setupGo" data-tab="property">Add the hotel address to see the weather</a>' : '') : WX.why === 'notfound' ? (boss() ? 'Weather: the hotel address was not found on the map' : '') : ''}</span>`;
  const u = '°' + (WX.unit === 'C' ? 'C' : '');
  return `<span id="wxNow" class="wxnow" title="${esc(WX.place ? 'Weather for ' + WX.place + ' (National Weather Service)' : 'National Weather Service')}">${WX_IC[WX.kind] || WX_IC.cloudy}<b>${esc(WX.temp)}${u}</b><span>${esc(WX.text)}</span>${WX.hi != null || WX.lo != null ? `<span class="wxhl">${WX.hi != null ? 'High ' + esc(WX.hi) + '°' : ''}${WX.hi != null && WX.lo != null ? ' · ' : ''}${WX.lo != null ? 'Low ' + esc(WX.lo) + '°' : ''}</span>` : ''}${WX.rain >= 20 ? `<span class="wxhl">${WX.kind === 'snow' ? 'Snow' : 'Rain'} ${esc(WX.rain)}%</span>` : ''}</span>`;
}
function wxBar() { wxLoad(); return `<span class="wxbar"><span class="wxsep" aria-hidden="true"></span><span id="wxClock">${esc(wxClock())}</span>${wxNow()}</span>`; }
setInterval(() => { const el = document.getElementById('wxClock'); if (el && S) { el.textContent = wxClock(); wxLoad(); } }, 20000);
