// Hotel Desk + UniFi guest Wi-Fi (owner, Dec 4). Two ways for a guest to get online, both through the official UniFi Network API:
//  1. Wi-Fi codes: at check-in Hotel Desk makes a UniFi hotspot voucher that lasts until check-out time, for N devices. The code is printed on the
//     registration card and the folio and shown on the reservation. At check-out the voucher is deleted.
//  2. Room number + last name: the hotel's UniFi hotspot sends guests to Hotel Desk's sign-in page (trivedipos.com/hotel/wifi/<slug>[+<slug>]).
//     The guest types the room number and last name; when they match a guest checked in now, Hotel Desk tells UniFi to let that device on until
//     check-out time (AUTHORIZE_GUEST_ACCESS). At most N devices per stay.
// How Hotel Desk reaches the hotel's UniFi box: through UniFi's cloud (api.ui.com "connector"), with an API key the owner makes at unifi.ui.com > API.
// The key is kept in this hotel's own storage (kv 'unifi'), is never sent back to any screen, and is never written to a log.
// Network calls happen only in tasks (hotel.js gives them fetch); everything else here is plain checks.
import { clip, err, now } from './hotel-rules.js';

export const DEF = { on: false, key: '', console: '', consoleName: '', site: '', siteName: '', prefix: null, autoCode: true, devices: 3, portal: false, kbps: 0 };
export const cfgOf = core => ({ ...DEF, ...(core.kv('unifi', null) || {}) });
export const screenCfg = u => { const { key, ...rest } = u; return { ...rest, hasKey: !!key, keyEnd: key ? key.slice(-4) : '' }; };
const API = 'https://api.ui.com';

// POST /unifi/save (owner / manager)
export function save(core, b) {
  const u = cfgOf(core);
  if (typeof b.key === 'string' && b.key.trim()) { const k = b.key.trim(); if (!/^[A-Za-z0-9_\-.]{16,200}$/.test(k)) throw err(400, 'That does not look like a UniFi API key. Copy it again from unifi.ui.com > API.'); u.key = k; u.prefix = null; }
  if (b.removeKey) { u.key = ''; u.on = false; }
  for (const k of ['console', 'consoleName', 'site', 'siteName']) if (k in b) u[k] = clip(b[k], k === 'console' ? 120 : 80);
  if ('console' in b) u.prefix = null;
  for (const k of ['on', 'autoCode', 'portal']) if (k in b) u[k] = !!b[k];
  if ('devices' in b) u.devices = Math.max(1, Math.min(10, Math.round(Number(b.devices)) || 3));
  if ('kbps' in b) u.kbps = Math.max(0, Math.min(1000000, Math.round(Number(b.kbps)) || 0));
  if (u.on && !(u.key && u.console && u.site)) throw err(400, 'Add the API key and pick the UniFi site first (Test the connection).');
  core.setKv('unifi', u); return screenCfg(u);
}

/* ---------- talking to UniFi (tasks only) ---------- */
async function raw(fetchFn, key, method, url, body) {
  let r; try { r = await fetchFn(url, { method, headers: { 'X-API-Key': key, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
  catch (e) { throw Object.assign(new Error('UniFi could not be reached. Try again in a minute.'), { code: 502 }); }
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
  return { status: r.status, ok: r.ok, j, t };
}
function why(x) {
  if (x.status === 401 || x.status === 403) return 'UniFi refused the API key. Make a new key at unifi.ui.com > API and paste it in again.';
  if (x.status === 429) return 'UniFi says too many requests. Wait a minute and try again.';
  const m = x.j && (x.j.message || x.j.error || (x.j.errors && JSON.stringify(x.j.errors))); return 'UniFi answered ' + x.status + (m ? ': ' + clip(String(m), 160) : '') + '.';
}
// a call to the Network app on the hotel's console, through the cloud. UniFi documents the path without "/proxy"; some consoles answer only with it: both are tried once and the one that works is kept.
async function net(core, u, fetchFn, method, path, body) {
  const tries = u.prefix != null ? [u.prefix] : ['', '/proxy'];
  let last = null;
  for (const pre of tries) {
    const x = await raw(fetchFn, u.key, method, API + '/v1/connector/consoles/' + encodeURIComponent(u.console) + pre + '/network/integration/v1' + path, body);
    if (x.status === 404 && u.prefix == null && pre === '') { last = x; continue; }
    if (!x.ok) throw Object.assign(new Error(why(x)), { code: x.status === 401 || x.status === 403 ? 400 : 502 });
    if (u.prefix == null) { const s = cfgOf(core); s.prefix = pre; core.setKv('unifi', s); u.prefix = pre; }
    return x.j;
  }
  throw Object.assign(new Error(why(last || { status: 404 })), { code: 502 });
}
const list = j => Array.isArray(j) ? j : j && Array.isArray(j.data) ? j.data : j && Array.isArray(j.vouchers) ? j.vouchers : j && Array.isArray(j.items) ? j.items : [];

// minutes from now until check-out time on the departure day, in the hotel's time zone (at least 60, at most 60 days)
export function minutesLeft(core, c, depart) {
  const tz = core.hotelTz || 'America/Chicago', t = /^(\d{1,2}):(\d{2})/.exec(String(c.checkoutTime || '11:00')) || [0, 11, 0];
  const guess = Date.parse(depart + 'T' + String(t[1]).padStart(2, '0') + ':' + t[2] + ':00Z');
  let off = 0; try { const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess)); const g = k => +p.find(x => x.type === k).value; off = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - guess; } catch (e) { off = -6 * 36e5; }
  const at = guess - off; return Math.max(60, Math.min(60 * 24 * 60, Math.round((at - now()) / 6e4)));
}
const nm = r => (r.room ? 'Room ' + r.room + ' ' : '') + (r.last || '');

// A check-in / check-out that made or removed a code by itself must never look failed: its answer only adds "wifi" or "wifiError".
export async function run(core, task, fetchFn) { const x = await run1(core, task, fetchFn); if (task.ext) return x.ok === false ? { wifiNote: x.error } : {}; if (!task.auto) return x; return x.ok === false ? { wifiError: x.error } : x.wifi ? { wifi: x.wifi } : {}; }
async function run1(core, task, fetchFn) {
  const u = cfgOf(core), c = core.cfg();
  try {
    if (!u.key) return { ok: false, error: 'Add the UniFi API key first (Setup > UniFi Wi-Fi).' };
    if (task.act === 'test') {   // list the consoles this key can see and the Network sites on each, so the manager can pick the right one
      const h = await raw(fetchFn, u.key, 'GET', API + '/v1/hosts?pageSize=100'); if (!h.ok) return { ok: false, error: why(h) };
      const hosts = list(h.j).slice(0, 30).map(x => ({ id: String(x.id || ''), name: String((x.reportedState && (x.reportedState.name || x.reportedState.hostname)) || x.name || x.id || '') })).filter(x => x.id);
      const out = [];
      for (const ho of hosts) { try { const s = await net(core, { ...u, console: ho.id, prefix: null }, fetchFn, 'GET', '/sites?limit=50'); out.push({ console: ho.id, consoleName: ho.name, sites: list(s).map(x => ({ id: String(x.id || ''), name: String(x.name || x.internalReference || 'Default') })) }); }
        catch (e) { out.push({ console: ho.id, consoleName: ho.name, sites: [], error: e.message }); } }
      const s0 = cfgOf(core); s0.prefix = null; core.setKv('unifi', s0);   // the right path is found again with the console picked
      return { ok: true, consoles: out };
    }
    if (!u.on || !u.console || !u.site) return { ok: false, error: 'UniFi Wi-Fi is not turned on for this hotel.' };
    const S = '/sites/' + encodeURIComponent(u.site);
    if (task.act === 'code') {   // make (or remake) the Wi-Fi code of one stay
      const r = core.getRes(task.res); if (r.status !== 'inhouse' && !task.force) return { ok: false, error: 'Wi-Fi codes are made for guests who are checked in.' };
      if (r.wifi && r.wifi.id && !task.again) return { ok: true, wifi: r.wifi, kept: true };
      // A stay that was extended (task.keep): the old code is left alone, so a guest who is online with it now is not cut off; it goes at check-out.
      const old = (r.wifi && r.wifi.old) || [];
      if (r.wifi && r.wifi.id) { if (task.keep) old.push(r.wifi.id); else try { await net(core, u, fetchFn, 'DELETE', S + '/hotspot/vouchers/' + encodeURIComponent(r.wifi.id)); } catch (e) { /* already gone */ } }
      const mins = minutesLeft(core, c, r.depart), name = clip(nm(r) + ' ' + r.conf, 60);
      const j = await net(core, u, fetchFn, 'POST', S + '/hotspot/vouchers', { count: 1, name, timeLimitMinutes: mins, authorizedGuestLimit: u.devices, ...(u.kbps ? { rxRateLimitKbps: u.kbps, txRateLimitKbps: u.kbps } : {}) });
      let v = list(j)[0] || (j && j.code ? j : null);
      if (!v || !v.code) { const l = list(await net(core, u, fetchFn, 'GET', S + '/hotspot/vouchers?limit=100')); v = l.filter(x => x.name === name).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0]; }
      if (!v || !v.code) return { ok: false, error: 'UniFi made the code but did not send it back. Look in UniFi > Hotspot > Vouchers for "' + name + '".' };
      const code = String(v.code).replace(/\D/g, '').length === 10 ? String(v.code).replace(/\D/g, '').replace(/^(\d{5})(\d{5})$/, '$1-$2') : String(v.code);
      const r2 = core.getRes(r.id); r2.wifi = { code, id: String(v.id || ''), until: r.depart, devices: u.devices, at: now(), ...(old.length ? { old: old.slice(-20) } : {}) }; r2.history.push({ at: now(), by: task.who || 'Hotel Desk', what: (task.keep ? 'New Wi-Fi code, the stay was extended (' : 'Wi-Fi code made (') + u.devices + ' devices, until check-out)' }); core.putRes(r2);
      return { ok: true, wifi: r2.wifi };
    }
    if (task.act === 'remove') {   // check-out: the code stops working
      const r = core.getRes(task.res); if (!(r.wifi && r.wifi.id)) return { ok: true };
      for (const id of r.wifi.old || []) { try { await net(core, u, fetchFn, 'DELETE', S + '/hotspot/vouchers/' + encodeURIComponent(id)); } catch (e) { /* already gone */ } }   // codes from before the stay was extended
      try { await net(core, u, fetchFn, 'DELETE', S + '/hotspot/vouchers/' + encodeURIComponent(r.wifi.id)); } catch (e) { return { ok: true, wifiError: e.message }; }
      const r2 = core.getRes(r.id); r2.wifi = { ...r2.wifi, removed: now() }; delete r2.wifi.id; delete r2.wifi.old; core.putRes(r2); return { ok: true };
    }
    if (task.act === 'login') {   // room + last name sign-in page: let this device on
      const r = core.getRes(task.res), mac = task.mac, mins = minutesLeft(core, c, r.depart);
      let cl = null;
      try { cl = list(await net(core, u, fetchFn, 'GET', S + '/clients?limit=10&filter=' + encodeURIComponent("macAddress.eq('" + mac + "')")))[0]; } catch (e) { cl = null; }
      for (let off = 0; !cl && off < 1000; off += 200) { const l = list(await net(core, u, fetchFn, 'GET', S + '/clients?limit=200&offset=' + off)); cl = l.find(x => String(x.macAddress || x.mac || '').toLowerCase() === mac); if (l.length < 200) break; }
      if (!cl) return { ok: false, error: 'Your device was not found on the hotel Wi-Fi. Make sure you are connected to the guest Wi-Fi and try again.' };
      await net(core, u, fetchFn, 'POST', S + '/clients/' + encodeURIComponent(cl.id) + '/actions', { action: 'AUTHORIZE_GUEST_ACCESS', timeLimitMinutes: mins, ...(u.kbps ? { rxRateLimitKbps: u.kbps, txRateLimitKbps: u.kbps } : {}) });
      const r2 = core.getRes(r.id), devs = (r2.wifiDevices || []).filter(x => x !== mac); devs.push(mac); r2.wifiDevices = devs.slice(-10); core.putRes(r2);
      return { ok: true, until: r.depart, minutes: mins };
    }
    return { ok: false, error: 'Unknown Wi-Fi job.' };
  } catch (e) { return { ok: false, error: e.message || 'UniFi did not answer.' }; }
}

// A Wi-Fi code lasts until the check-out day it was made for. When the stay is extended the guest needs a new one (owner, Dec 25 2026:
// 87 guests had a dead code because nothing did this). `due` = this stay's code ends before the guest leaves.
export const due = r => !!(r && r.status === 'inhouse' && r.wifi && r.wifi.code && r.wifi.id && !r.wifi.removed && r.wifi.until && r.depart > r.wifi.until);
const RETRY = 60 * 6e4;
// Every 15 minutes (hotel.js, cron): stays extended without the reservation being saved (night audit, calendar, chat). A few at a time.
export async function renewDue(core, fetchFn, max = 10) {
  const u = cfgOf(core); if (!u.on || !u.key || !u.autoCode) return 0;
  const tried = core.wifiTried = core.wifiTried || new Map(); let n = 0;
  for (const r of core.activeRes().filter(due).filter(r => now() - (tried.get(r.id) || 0) > RETRY).slice(0, max)) {
    const cur = core.getRes(r.id); if (!due(cur)) continue;
    const x = await run1(core, { act: 'code', res: r.id, again: true, keep: true, who: 'Hotel Desk' }, fetchFn);
    if (x.ok === false) { tried.set(r.id, now()); break; }   // UniFi is not answering: the next run goes on
    tried.delete(r.id); n++;
  }
  return n;
}

// After a check-in / check-out on any screen: make or remove the Wi-Fi code by itself (only when the hotel turned it on).
export function afterReq(core, req, res) {
  if (!res || res.status !== 200 || res.task || !req || req.path !== '/op') return null;
  const u = cfgOf(core); if (!u.on || !u.key) return null; const op = (req.body || {}).op, a = (req.body || {}).a || {}, j = res.json || {};
  if (u.autoCode && (op === 'checkIn' || op === 'walkIn' || (op === 'aiCheckIn' && j.mode === 'now'))) { const id = op === 'checkIn' ? a.id : j.id; if (id) return { kind: 'unifi', act: 'code', res: Number(id), auto: true, who: clip(req.me && (req.me.name || req.me.email), 60) }; }
  if (u.autoCode && op !== 'checkOut' && (a.id || a.res)) { try { const r = core.getRes(a.id || a.res); if (due(r)) return { kind: 'unifi', act: 'code', res: r.id, again: true, keep: true, auto: true, who: clip(req.me && (req.me.name || req.me.email), 60) }; } catch (e) { /* that number was not a reservation */ } }
  if (op === 'checkOut' && a.id) { try { const r = core.getRes(a.id); if (r.wifi && r.wifi.id) return { kind: 'unifi', act: 'remove', res: r.id, auto: true }; } catch (e) { /* none */ } }
  return null;
}

/* ---------- the sign-in page (public) ---------- */
// POST /pub/wifilogin { room, last, mac }  -> checks, then the task authorizes the device. No guest data is sent back: only "you are online until ...".
export function portalLogin(core, c, req, limited) {
  const u = cfgOf(core); if (!(u.on && u.portal)) throw err(404, 'Wi-Fi sign-in is not turned on for this hotel.');
  const b = req.body || {}, ip = req.ip || '?';
  if (limited(core, 'wifi:' + ip, 12, 10 * 6e4)) throw err(429, 'Too many tries. Wait 10 minutes and try again, or ask the front desk.');
  const mac = String(b.mac || '').toLowerCase().replace(/-/g, ':'); if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac)) throw err(400, 'Open this page from the hotel guest Wi-Fi (connect to it first, then open any web page).');
  const room = clip(b.room, 10).trim().toUpperCase(), last = clip(b.last, 60).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!room || !last) throw err(400, 'Type your room number and your last name.');
  const r = core.activeRes().find(x => x.status === 'inhouse' && String(x.room || '').toUpperCase() === room && String(x.last || '').trim().toLowerCase().replace(/\s+/g, ' ') === last);
  if (!r) { core.log('Wi-Fi', 'sign-in failed for room ' + room); throw err(403, 'That room number and last name do not match a guest staying now. Check the spelling, or ask the front desk.'); }
  if (!(r.wifiDevices || []).includes(mac) && (r.wifiDevices || []).length >= u.devices) throw err(403, 'This room already has ' + u.devices + ' devices online. Ask the front desk for more.');
  core.log('Wi-Fi', 'room ' + room + ' signed in a device');
  return { status: 200, json: { ok: true }, task: { kind: 'unifi', act: 'login', res: r.id, mac } };
}
export function portalInfo(core, c, hotel) { const u = cfgOf(core); return { name: c.name || hotel.name, on: !!(u.on && u.portal), devices: u.devices }; }

// The page itself (served by index.js at /hotel/wifi/<slug>[+<slug>...]). Plain HTML, no outside files.
export function portalPage(slugs) {
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Hotel Wi-Fi</title>
<style>body{font:17px system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;background:#f3f6fb;color:#1c2430}main{max-width:420px;margin:0 auto;padding:28px 18px}h1{font-size:24px;margin:0 0 4px}p{color:#4a5566}label{display:block;margin:14px 0 4px;font-weight:600}input,select{width:100%;box-sizing:border-box;font:inherit;padding:12px;border:1px solid #c8d2e0;border-radius:10px;background:#fff}button{margin-top:18px;width:100%;padding:14px;font:inherit;font-weight:700;color:#fff;background:#0b57d0;border:0;border-radius:10px}button:disabled{opacity:.6}.err{color:#b3261e;margin-top:12px;min-height:1em}.ok{background:#e3f5e8;color:#1d6b35;padding:16px;border-radius:10px;font-weight:600}.small{font-size:13px;color:#6b7686;margin-top:22px}</style></head>
<body><main><h1 id="t">Hotel Wi-Fi</h1><p>Sign in with your room number and the last name on your reservation.</p>
<form id="f"><div id="hw" hidden><label for="h">Hotel</label><select id="h"></select></div>
<label for="room">Room number</label><input id="room" inputmode="numeric" autocomplete="off" required>
<label for="last">Last name</label><input id="last" autocomplete="family-name" required>
<button id="go" type="submit">Connect</button><div class="err" id="e" role="alert"></div></form><div id="done" hidden class="ok"></div>
<p class="small">Only guests staying at the hotel can sign in. Your name is used only to check your stay.</p></main>
<script>
const SL=${JSON.stringify(slugs.map(esc))},Q=new URLSearchParams(location.search),mac=(Q.get('id')||Q.get('mac')||'').toLowerCase(),go=(Q.get('url')||'');
const api=(s,n,b)=>fetch('/hotel/book/'+s+'/api/'+n,b?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}:{}).then(async r=>{const j=await r.json().catch(()=>({}));if(!r.ok||j.ok===false)throw new Error(j.error||'Something went wrong. Ask the front desk.');return j;});
(async()=>{const hs=[];for(const s of SL){try{const i=await api(s,'wifiinfo');if(i.on)hs.push({s,n:i.name});}catch(e){}}
 if(!hs.length){document.getElementById('e').textContent='Wi-Fi sign-in is not available right now. Ask the front desk.';document.getElementById('go').disabled=true;return;}
 document.getElementById('t').textContent=hs.length===1?hs[0].n+' Wi-Fi':'Hotel Wi-Fi';const sel=document.getElementById('h');sel.innerHTML=hs.map(x=>'<option value="'+x.s+'">'+x.n.replace(/[<>&"]/g,'')+'</option>').join('');document.getElementById('hw').hidden=hs.length<2;})();
document.getElementById('f').addEventListener('submit',async ev=>{ev.preventDefault();const e=document.getElementById('e'),b=document.getElementById('go');e.textContent='';b.disabled=true;b.textContent='Connecting…';
 try{const j=await api(document.getElementById('h').value,'wifilogin',{room:document.getElementById('room').value,last:document.getElementById('last').value,mac});
  document.getElementById('f').hidden=true;const d=document.getElementById('done');d.hidden=false;d.textContent='You are online until check-out. Enjoy your stay!';if(/^https?:/.test(go))setTimeout(()=>{location.href=go;},2500);}
 catch(x){e.textContent=x.message;b.disabled=false;b.textContent='Connect';}});
</script></body></html>`;
}

/* ---------- UniFi "External Authorization" (UniFi 11.1+, owner, Dec 4) ----------
   UniFi's own sign-in page shows Room Number + Last Name boxes and sends what the guest typed to /hotel/wifiauth/<slug>.
   Ubiquiti does not publish the exact shape of that message, so the fields are looked for by name anywhere in it, and the last few
   messages are kept (in this hotel's storage, for 2 days) so the owner/Claude can see what UniFi really sends: Setup > UniFi Wi-Fi.
   On a match: Hotel Desk itself tells UniFi to let the device on (AUTHORIZE_GUEST_ACCESS) AND answers 200 {success:true}; no match: 403. */
function pick(obj, names, depth) {
  if (obj == null || depth > 5) return '';
  if (Array.isArray(obj)) { for (const x of obj) { if (x && typeof x === 'object' && ('name' in x || 'key' in x || 'label' in x || 'id' in x) && 'value' in x) { const k = String(x.name || x.key || x.label || x.id).toLowerCase().replace(/[^a-z]/g, ''); if (names.includes(k)) return String(x.value == null ? '' : x.value); } const v = pick(x, names, depth + 1); if (v) return v; } return ''; }
  if (typeof obj === 'object') { for (const [k, v] of Object.entries(obj)) { const n = k.toLowerCase().replace(/[^a-z]/g, ''); if (names.includes(n) && v != null && typeof v !== 'object') return String(v); } for (const v of Object.values(obj)) { if (v && typeof v === 'object') { const x = pick(v, names, depth + 1); if (x) return x; } } }
  return '';
}
export function extAuthFields(b) {
  const room = pick(b, ['room', 'roomnumber', 'roomno', 'roomnum', 'roomid'], 0), last = pick(b, ['lastname', 'last', 'surname', 'familyname', 'lname'], 0);
  const mac = pick(b, ['mac', 'macaddress', 'clientmac', 'clientmacaddress', 'devicemac', 'stamac', 'usermac', 'id'], 0).toLowerCase().replace(/-/g, ':');
  return { room, last, mac: /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac) ? mac : '' };
}
const maskBody = b => { try { return JSON.parse(JSON.stringify(b, (k, v) => typeof v === 'string' && v.length > 120 ? v.slice(0, 120) + '…' : v)); } catch (e) { return {}; } };
export function extAuth(core, c, req, limited) {
  const u = cfgOf(core), b = req.body || {}, f = extAuthFields(b), ip = req.ip || '?';
  const log = core.kv('wifiauthlog', []).filter(x => x.at > now() - 2 * 864e5).slice(-7); log.push({ at: now(), method: req.method, keys: Object.keys(b).slice(0, 30), body: maskBody(b), got: { room: f.room, last: f.last ? f.last[0] + '…' : '', mac: f.mac } }); core.setKv('wifiauthlog', log);
  if (b.event === 'test') return { status: 200, json: { approved: true, success: true, message: 'Hotel Desk received the test.' } };   // UniFi's Test button sends {event:'test', site_id, sent_at}
  if (!(u.on && u.key)) return { status: 403, json: { approved: false, success: false, authorized: false, message: 'Wi-Fi sign-in is not set up at this hotel. Ask the front desk.' } };
  if (limited(core, 'wifiauth:' + ip + ':' + f.mac, 15, 10 * 6e4)) return { status: 429, json: { approved: false, success: false, authorized: false, message: 'Too many tries. Wait 10 minutes or ask the front desk.' } };
  const room = String(f.room).trim().toUpperCase(), last = String(f.last).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!room || !last) return { status: 400, json: { approved: false, success: false, authorized: false, message: 'Type your room number and last name.' } };
  const r = core.activeRes().find(x => x.status === 'inhouse' && String(x.room || '').toUpperCase() === room && String(x.last || '').trim().toLowerCase().replace(/\s+/g, ' ') === last);
  if (!r) { core.log('Wi-Fi', 'room sign-in did not match for room ' + clip(room, 10)); return { status: 403, json: { approved: false, success: false, authorized: false, message: 'That room number and last name do not match a guest staying now. Check the spelling or ask the front desk.' } }; }
  if (f.mac && !(r.wifiDevices || []).includes(f.mac) && (r.wifiDevices || []).length >= u.devices) return { status: 403, json: { approved: false, success: false, authorized: false, message: 'This room already has ' + u.devices + ' devices online. Ask the front desk.' } };
  core.log('Wi-Fi', 'room ' + room + ' signed in a device');
  const mins = minutesLeft(core, c, r.depart);
  // UniFi's External Authorization only lets the guest on when the answer says approved:true (help.ui.com article 45659776618519, checked Dec 16 2026).
  // Before, we sent success/authorized only: UniFi read that as "denied", and the guest got in only on the 2nd try because our own API call had already let the device on.
  const ok = { approved: true, expires_at: Math.floor(now() / 1000) + mins * 60, ...(u.kbps ? { rate_limit_down_kbps: Math.max(2, Math.min(100000, u.kbps)), rate_limit_up_kbps: Math.max(2, Math.min(100000, u.kbps)) } : {}),
    success: true, authorized: true, status: 'authorized', timeLimitMinutes: mins, minutes: mins, message: 'Welcome! You are online until check-out.' };
  return f.mac ? { status: 200, json: ok, task: { kind: 'unifi', act: 'login', res: r.id, mac: f.mac, ext: true } } : { status: 200, json: ok };
}
