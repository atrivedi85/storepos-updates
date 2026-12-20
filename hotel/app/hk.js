// Hotel Desk: the simple housekeeping screen (Dec 20 2026). For housekeeping (hk) and the supervisor (hks); built for a phone.
// Big buttons Dirty / Cleaning / Clean (/ Inspected for the supervisor), "Report damage" opens the camera straight away, no money or guest details
// (the server does not send them to these logins; see cloud/src/hotel-hk.js). Works offline through offline.js (changes wait and are sent later).
// Also here: the desk side's list of damage reports (Housekeeping Center > Damage reports).
'use strict';
const HK_FLOOR_KEY = 'hd_hkfloor';
const hkFloorPref = () => { try { return localStorage.getItem(HK_FLOOR_KEY) || ''; } catch (e) { return ''; } };
const hkFloorSet = f => { try { localStorage.setItem(HK_FLOOR_KEY, f); } catch (e) { /* not kept */ } };
const hkRank = k => ({ dirty: 0, cleaning: 1, clean: 2, inspected: 3 })[k];
const hkNum = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });
let HKD = null;   // the damage report being written: { room, photo, thumb }
function vHkSimple() {
  const rooms = S.config.rooms, floors = [...new Set(rooms.map(r => r.floor || ''))].sort(hkNum), my = hkFloorPref(), sup = S.me.role === 'hks';
  const stOf = no => HDOff.statusOf(S.roomstate[no]);
  const list = rooms.filter(r => !my || (r.floor || '') === my).sort((a, b) => hkRank(stOf(a.no)) - hkRank(stOf(b.no)) || hkNum(a.no, b.no));
  const cnt = k => list.filter(r => stOf(r.no) === k).length;
  const btns = sup ? ['dirty', 'cleaning', 'clean', 'inspected'] : ['dirty', 'cleaning', 'clean'];
  const card = rm => {
    const no = esc(rm.no), k = stOf(rm.no), st = S.roomstate[rm.no] || {}, ooo = isOOO(rm.no, B()), g = inRoom(rm.no);
    return `<div class="hksc ${k}"><div class="hksh"><span class="hksno">${no}${wrench(rm.no)}</span><span class="hksty">${esc(rm.type)}${rm.floor ? ' · Floor ' + esc(rm.floor) : ''}</span><span class="hksbd ${k}">${HDOff.WORD[k]}${st.queued ? ' ⏳' : ''}</span></div>
      <div class="hksinfo">${ooo ? '<b class="hkso">Out of order</b>' : g ? 'Occupied' : 'Vacant'} · ${esc(service(rm.no))}${st.dnd ? ' · <b class="hkso">Do not disturb</b>' : ''}${typeof hkPreText === 'function' && hkPreText(rm.no) ? ' · ' + esc(hkPreText(rm.no)) : ''}</div>${st.note ? `<div class="hksnote">${esc(st.note)}</div>` : ''}
      <div class="hksbtns n${btns.length}">${btns.map(b => `<button type="button" class="hksb ${b} ${b === k ? 'on' : ''}" data-hks="mark" data-room="${no}" data-status="${b}">${HDOff.WORD[b]}</button>`).join('')}</div>
      <div class="hksmore"><button type="button" class="hksdmg" data-hks="damage" data-room="${no}">📷 Report damage</button><button type="button" class="hkswo" data-act="woNew" data-room="${no}">🔧 Work order</button></div></div>`;
  };
  const open = (S.workorders || []).filter(w => w.status === 'open').length;
  return `<div class="hks"><div class="hkstop"><h1>Housekeeping</h1><span class="hksme">${esc(S.me.name)}</span></div>
    <div class="hksfilter"><button type="button" class="${my ? '' : 'on'}" data-hks="floor" data-floor="">All rooms</button><button type="button" class="${my ? 'on' : ''}" data-hks="floor" data-floor="${esc(my || floors[0] || '')}">My floor</button>
      ${my ? `<select id="hksFloor" aria-label="My floor">${floors.map(f => `<option value="${esc(f)}" ${f === my ? 'selected' : ''}>Floor ${esc(f)}</option>`).join('')}</select>` : ''}<button type="button" data-nav="wo" class="hkswol">🔧 ${open || ''}</button></div>
    <div class="hkssum"><span class="dirty">${cnt('dirty')} dirty</span><span class="cleaning">${cnt('cleaning')} cleaning</span><span class="clean">${cnt('clean')} clean</span>${sup ? `<span class="inspected">${cnt('inspected')} inspected</span>` : ''}</div>
    <input type="file" id="hksCam" accept="image/*" capture="environment" hidden>
    ${list.map(card).join('') || '<div class="empty">No rooms to show.</div>'}</div>`;
}
/* ---- one tap = one change ---- */
async function hkMarkRoom(room, status) {
  const old = S.roomstate[room] || {}, sp = HDOff.SPEC[status]; if (HDOff.statusOf(old) === status) return;
  const seen = Math.max(+old.markAt || 0, +old.cleanAt || 0, +old.dirtyAt || 0);
  if (typeof offIsDown === 'function' && offIsDown()) return run(async () => { await op('hkMark', { room, status }); });
  S.roomstate[room] = { ...old, cond: sp.cond, stage: sp.stage }; render();   // the button answers at once; the server confirms
  await run(async () => {
    const r = await op('hkMark', { room, status, seen });
    if (r && r.applied === false) toast('Room ' + room + ' was already changed to ' + HDOff.WORD[r.status] + ' by ' + (r.by || 'someone') + '. That was kept.', true);
    await refresh();
  });
  if (S && S.roomstate[room] && HDOff.statusOf(S.roomstate[room]) !== status && !(typeof offIsDown === 'function' && offIsDown())) { try { await refresh(); } catch (e) { /* next check */ } }
}
/* ---- damage photo ---- */
function hkShrink(file, max, q) {
  return new Promise((ok, no) => {
    const fr = new FileReader(); fr.onerror = () => no(new Error('The photo could not be read.'));
    fr.onload = () => { const im = new Image(); im.onerror = () => no(new Error('The photo could not be opened.')); im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', q)); }; im.src = fr.result; };
    fr.readAsDataURL(file);
  });
}
function hkDamageSheet() {
  $('#modal').innerHTML = `<div class="mback"><div class="mbox hkdmgwin"><h3>Report damage · Room ${esc(HKD.room)}</h3>${HKD.photo ? `<img class="hkdmgimg" src="${HKD.photo}" alt="Photo of the damage">` : ''}
    <label>What is damaged? (short note)<textarea id="hkdNote" maxlength="300" rows="3" placeholder="For example: hole in the wall by the bed"></textarea></label><div class="hkdmgerr" id="hkdErr"></div>
    <div class="hkdmgbtns"><button type="button" class="btn" data-hks="dmgCancel">Cancel</button><button type="button" class="btn green" data-hks="dmgSend">Send report</button></div></div></div>`;
  const t = $('#hkdNote'); if (t) t.focus();
}
async function hkDamageSend() {
  const note = ($('#hkdNote') || {}).value || ''; if (!HKD || (!HKD.photo && !note.trim())) { $('#hkdErr').textContent = 'Take a photo or write a short note.'; return; }
  const d = HKD; $('#modal').innerHTML = ''; HKD = null;
  await run(async () => { const r = await op('hkDamageAdd', { room: d.room, note, photo: d.photo, thumb: d.thumb }); toast(r && r.queued ? 'Saved. It is sent when the internet is back.' : 'Damage report sent to the front desk.'); });
}
/* ---- the desk side: the list of reports ---- */
const hkDmgBtn = () => S && S.hkDmg ? `<button type="button" class="btn sm" data-hks="dmgList">📷 Damage reports (${S.hkDmg})</button>` : '';
async function hkDmgList() {
  await run(async () => {
    const l = (await op('hkDamageList', {})).list;
    $('#modal').innerHTML = `<div class="mback"><div class="mbox hkdmgwin"><h3>Damage reports</h3>${l.length ? l.map(x => `<div class="hkdrow"><button type="button" class="hkdth" data-hks="dmgView" data-id="${x.id}">${x.thumb ? `<img src="${x.thumb}" alt="">` : '📝'}</button><div><b>Room ${esc(x.room)}</b> · ${esc(x.by)}<div class="hint">${esc(stamp(x.at))}</div><div>${esc(x.note)}</div>${boss() ? `<button type="button" class="btn sm red" data-hks="dmgDel" data-id="${x.id}">Delete</button>` : ''}</div></div>`).join('') : '<p class="empty">No damage reports.</p>'}<div class="hkdmgbtns"><button type="button" class="btn" data-hks="dmgCancel">Close</button></div></div></div>`;
  });
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-hks]'); if (!b || !S) return; const k = b.dataset.hks;
  if (k === 'mark') return void hkMarkRoom(b.dataset.room, b.dataset.status);
  if (k === 'floor') { hkFloorSet(b.dataset.floor); return render(); }
  if (k === 'damage') { HKD = { room: b.dataset.room, photo: '', thumb: '' }; const cam = $('#hksCam'); if (cam) { cam.value = ''; cam.click(); } return; }   // the camera opens right away
  if (k === 'dmgCancel') { HKD = null; $('#modal').innerHTML = ''; return; }
  if (k === 'dmgSend') return void hkDamageSend();
  if (k === 'dmgList') return void hkDmgList();
  if (k === 'dmgView') return void run(async () => { const it = (await op('hkDamageGet', { id: +b.dataset.id })).item; $('#modal').innerHTML = `<div class="mback"><div class="mbox hkdmgwin"><h3>Room ${esc(it.room)} · ${esc(it.by)}</h3>${it.dataUrl ? `<img class="hkdmgimg" src="${it.dataUrl}" alt="Damage photo">` : ''}<p>${esc(it.note)}</p><div class="hkdmgbtns"><button type="button" class="btn" data-hks="dmgList">Back</button></div></div></div>`; });
  if (k === 'dmgDel') return void run(async () => { await op('hkDamageDelete', { id: +b.dataset.id }); await refresh(); hkDmgList(); });
});
document.addEventListener('change', async e => {
  const t = e.target; if (!t || !S) return;
  if (t.id === 'hksFloor') { hkFloorSet(t.value); return render(); }
  if (t.id === 'hksCam' && t.files && t.files[0] && HKD) { try { HKD.photo = await hkShrink(t.files[0], 1280, 0.72); HKD.thumb = await hkShrink(t.files[0], 240, 0.6); hkDamageSheet(); } catch (x) { HKD = null; toast(x.message, true); } }
});
