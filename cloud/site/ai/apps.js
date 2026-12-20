/* TrivediAI "Your apps" (Dec 20 2026). TrivediAI can look things up, read only, in the person's OWN apps on trivedipos.com (Hotel Desk, Store POS, Back Office),
   only the ones this login already has. This file adds the "Your apps" button in the sidebar, a panel with one on / off switch per app (kept in this browser,
   default on), and the small source chip under an answer that used an app ("From Hotel Desk · Evansville Inn & Suites").
   Server: cloud/src/ai-apps.js (GET /api/tai/apps, and the lookups inside /api/tai/part). app.js calls TaiApps.mount(...), TaiApps.wanted() when a question is sent, TaiApps.chips(message). */
(() => {
'use strict';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PLUG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3v5M15 3v5M6 8h12v4a6 6 0 01-12 0V8zM12 18v3"/></svg>';
const KEY = 'tai.apps.off';
const $ = s => document.querySelector(s);
let call = null, list = [], msg = '', loaded = false;
const off = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch (e) { return []; } };
const setOff = a => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) { /* private mode: the switch lasts until the page closes */ } };
const isOn = id => !off().includes(id);
function wanted() { return list.filter(a => isOn(a.id)).map(a => a.id); }   // the apps left switched on (the website still checks what this login really has)
function chips(m) {
  const l = m && Array.isArray(m.src) ? m.src : []; if (!l.length) return '';
  const seen = new Set(), out = [];
  for (const x of l) { const t = 'From ' + (x.name || 'your app') + (x.place ? ' \u00b7 ' + x.place : ''); if (seen.has(t)) continue; seen.add(t); out.push('<span class="srcchip" title="TrivediAI looked this up for you (read only)' + (x.what ? ': ' + esc(x.what) : '') + '">' + esc(t) + '</span>'); }
  return '<div class="srcchips" aria-label="Where this came from">' + out.join('') + '</div>';
}
function draw() {
  const d = $('#appsdlg'); if (!d) return;
  const rows = list.map(a => '<li class="approw"><label class="memsw"><input type="checkbox" role="switch" data-app="' + esc(a.id) + '"' + (isOn(a.id) ? ' checked' : '') + '><span>' + esc(a.name) + '</span><small>' + esc(a.places.join(' \u00b7 ')) + '</small></label></li>').join('');
  d.querySelector('.kitbox').innerHTML = '<h2 id="appsT">Your apps</h2><p class="hint">TrivediAI can look things up in your own apps to answer you, for example how many rooms a hotel sold last night. It only reads: it never changes anything, and it only sees what your login can already open.</p>' +
    (msg ? '<p class="err" role="alert">' + esc(msg) + '</p>' : '') +
    (list.length ? '<ul class="applist">' + rows + '</ul>' : '<p class="memnone">' + (loaded ? 'No apps are connected to your login yet. Ask the owner to turn on Hotel Desk, Store POS or the Back Office for you.' : 'Loading\u2026') + '</p>') +
    '<p class="hint">The switches are kept in this browser. Passwords, card numbers and ID numbers are never shown to TrivediAI.</p><div class="acts"><button type="button" class="btn line" id="appsClose">Close</button></div>';
}
async function load() { try { const r = await call('GET', 'apps'); list = Array.isArray(r.apps) ? r.apps : []; msg = ''; } catch (e) { msg = e.message; } loaded = true; const b = $('#appsBtn'); if (b) b.hidden = !list.length; draw(); }
function mount(o) {
  call = o.api; if ($('#appsBtn')) return;
  const side = o.side || $('.side'), foot = side && side.querySelector('.sfoot'); if (!side) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'snew'; b.id = 'appsBtn'; b.hidden = true; b.innerHTML = PLUG + '<span>Your apps</span>'; side.insertBefore(b, foot || null);
  const d = document.createElement('dialog'); d.className = 'kit'; d.id = 'appsdlg'; d.setAttribute('aria-labelledby', 'appsT'); d.innerHTML = '<div class="kitbox"></div>'; (side.closest('.shell') || document.body).appendChild(d);
  b.onclick = () => { const sh = $('#sh'); if (sh) sh.classList.remove('open'); draw(); d.showModal(); };
  d.addEventListener('click', e => { if (e.target.closest('#appsClose')) d.close(); });
  d.addEventListener('change', e => { const id = e.target && e.target.dataset && e.target.dataset.app; if (!id) return; const o2 = off().filter(x => x !== id); if (!e.target.checked) o2.push(id); setOff(o2); });
  load();
}
window.TaiApps = { mount, chips, wanted, _list: () => list };
})();
