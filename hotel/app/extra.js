// Hotel Desk: the screens for online pre-check-in (desk side), Setup > Import Data and Setup > Backup and Restore. Loaded after app.js, so it shares its helpers:
// S, ED, op, api, run, esc, money, toast, $, render, view, boss, openNew, printReg. Every button here uses data-xa="..." (not data-act), so the main click handler never sees it.
'use strict';
const X = { imp: null, bk: null, rs: null };
const xOn = () => ((S.config.rules || {}).precheck || {}).on !== false;
const xOwner = () => S.me.role === 'owner' || S.me.master;
const xSave = (name, mime, b64) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const url = URL.createObjectURL(new Blob([u], { type: mime })), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); };
const xFile = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('That file could not be read.')); r.readAsArrayBuffer(f); });
const xText = async f => new TextDecoder('utf-8').decode(await xFile(f));

/* ---------- online pre-check-in: what the desk sees ---------- */
function xResActs(r) {
  if (!r || !r.id || !xOn()) return '';
  const A = (k, t) => `<a href="#" data-xa="${k}">${t}</a>`;
  return (r.status === 'reserved' ? A('pcSend', 'Send Pre-Check-In Link') + A('pcCopy', 'Copy Pre-Check-In Link') : '') + (r.pc ? A('pcView', 'Pre-Check-In Details') : '');
}
function xCheckInInfo(r) {
  const pc = r.pc || {}, bits = [pc.eta ? 'arriving ' + esc(pc.eta) : '', r.vehicle ? 'vehicle ' + esc(r.vehicle) : '', (r.adults || 1) + ' adult' + (r.adults > 1 ? 's' : '') + (r.children ? ', ' + r.children + ' child' + (r.children > 1 ? 'ren' : '') : '')].filter(Boolean);
  return `<div class="gnotes xpc"><p><b>Pre-checked in online</b> ${pc.at ? '(' + esc(stamp(pc.at)) + ')' : ''}<br>${bits.join(' · ')}<br>${pc.idPhoto ? 'ID photo on file. ' : ''}${pc.sig ? 'Signed the registration card online. ' : ''}${pc.policyAt ? 'Accepted the hotel policies.' : ''}</p></div>`;
}
async function xPrintReg(r) { if (r.pc && r.pc.sig) { try { const f = await api('/pcfile?id=' + r.id + '&kind=sig'); return printReg(r, f.dataUrl); } catch (e) { /* print without it */ } } printReg(r); }
function xFindProfiles(list) {
  X.profiles = list; if (!list.length) return '';
  return `<h2>Guest profiles from an import</h2><div class="wrap"><table><tr><th>Guest</th><th>Phone</th><th>E-mail</th><th>City</th><th>Old guest #</th><th></th></tr>${list.map((p, i) => `<tr><td><b>${esc((p.last + (p.first ? ', ' + p.first : '')).toUpperCase())}</b></td><td>${esc(p.phone)}</td><td>${esc(p.email)}</td><td>${esc(p.city)}</td><td>${esc(p.oldId)}</td><td><button class="btn sm blue" data-xa="profBook" data-i="${i}">New reservation</button></td></tr>`).join('')}</table></div>`;
}
async function xPcView() {
  const r = ED.r, pc = r.pc; if (!pc) return;
  const pics = []; for (const [k, label] of [['id', 'ID photo'], ['sig', 'Signature']]) if (pc[k === 'id' ? 'idPhoto' : 'sig']) pics.push(`<div class="xpic"><b>${label}</b> <button class="btn sm" data-xa="pcShow" data-kind="${k}">Show</button> <button class="btn sm" data-xa="pcClear" data-kind="${k}">Remove</button><div id="xpic_${k}"></div></div>`);
  $('#modal').insertAdjacentHTML('beforeend', `<div class="mback" id="xpcm"><div class="mbox sm"><div class="mtitle thin">Pre-Check-In: ${esc(gname(r))}</div><div class="xbody"><dl class="xdl"><dt>Sent on</dt><dd>${esc(stamp(pc.at))} (${pc.n || 1} time${(pc.n || 1) > 1 ? 's' : ''})</dd><dt>Arriving</dt><dd>${esc(pc.eta || 'not said')}</dd><dt>Vehicle</dt><dd>${esc(r.vehicle || 'not given')}</dd><dt>Guests</dt><dd>${r.adults} adults, ${r.children || 0} children</dd><dt>Policies</dt><dd>${pc.policyAt ? 'Accepted ' + esc(stamp(pc.policyAt)) : 'Not accepted'}</dd></dl>${pics.join('') || '<p class="hint">No pictures on file.</p>'}<p class="hint">The ID photo is kept under Setup > Privacy and Data. Looking at it is written in View Changes.</p></div><div class="mfoot"><button class="btn" data-xa="pcClose">Close</button></div></div></div>`);
}

/* ---------- Setup pages ---------- */
function xSetup(kind) {
  const head = `<p class="backl"><a href="#" data-act="setupHome">‹ Setup</a></p><h1>${kind === 'import' ? 'Import Data' : 'Backup and Restore'}</h1><div id="xBox"><div class="hint">Loading…</div></div>`;
  setTimeout(() => (kind === 'import' ? xImpStart() : xBkStart()), 0); return head;
}
const xBox = html => { const b = $('#xBox'); if (b) b.innerHTML = html; };

/* ----- backup and restore ----- */
async function xBkStart() {
  await run(async () => {
    if (!xOwner()) return xBox('<div class="card"><p>Only the hotel owner can download all of the hotel\'s data, and only the website seller can restore a backup. Ask the owner.</p></div>');
    X.bk = await api('/backup/info'); xBkDraw();
  });
}
function xBkDraw(msg) {
  const b = X.bk, c = b.counts, nights = b.nightly.map(n => `<tr><td>${esc(n.day)}</td><td>${esc(stamp(n.at))}</td><td><button class="btn sm" data-xa="bkNightly" data-day="${esc(n.day)}">Download</button></td></tr>`).join('');
  xBox(`${msg ? `<p class="okmsg">${msg}</p>` : ''}<div class="card"><h2>Download all hotel data</h2><p>One .zip file with everything this hotel has: rooms, room types and rates, reservations, guests, folios, payments (card type and last 4 digits only), companies, groups, members, settings and history. Open it in a spreadsheet, or keep it safe. A README.txt inside explains each file.</p>
    <p class="hint">Right now: ${c.reservations} reservations, ${c.folioLines} folio lines, ${c.companies} companies, ${c.groups} groups, ${c.members} members, ${c.rooms} rooms.</p><p class="hint">It never holds card numbers, logins or PINs. ID photos taken by AI Check-in ARE in this download (newest first, up to about 30 MB; photos guests sent online are not). The nightly copies leave them out. It holds guest names, phones and e-mails, so keep it private.</p><button class="btn blue" id="xDl" data-xa="bkDownload">Download all hotel data</button><div class="err" id="xBkErr"></div></div>
  <div class="card"><h2>Nightly copies</h2>${b.nightlyOn ? `<p>A copy of the hotel's data is saved here every night and the last ${b.keepDays} are kept (without room photos). Download one if something goes wrong. Turn this off in Setup > Privacy and Data.</p>` : '<p>Nightly copies are turned off (Setup > Privacy and Data).</p>'}${nights ? `<div class="wrap"><table><tr><th>Day</th><th>Saved</th><th></th></tr>${nights}</table></div>` : '<p class="hint">No copy yet. The first one is made tonight after 3 AM hotel time.</p>'}</div>
  <div class="card"><h2>Restore from backup</h2>${b.master ? (b.empty ? '<p>Choose a backup file (the .zip you downloaded, or hotel-backup.json). You will see what is inside before anything is put back. This hotel is empty, so it can be restored into.</p><label class="filebtn xfile">Choose backup file<input type="file" id="xRsFile" accept=".zip,.json,application/zip,application/json" data-xchange="rsFile"></label><div id="xRsOut"></div>' : '<p>This hotel already has reservations, companies or other records. A backup can only be restored into an <b>empty</b> hotel, so nothing here can be overwritten. To restore, ask the website seller to add a new hotel and restore into that one.</p>') : '<p>Only the website seller (master account) can restore a backup, and only into an empty hotel.</p>'}</div>`);
}
async function xBkDownload() { const bt = $('#xDl'); bt.disabled = true; bt.textContent = 'Making the file…'; try { const r = await api('/backup/download'); xSave(r.name, 'application/zip', r.zip); X.bk = await api('/backup/info'); xBkDraw('Downloaded ' + esc(r.name) + ' (' + Math.round(r.bytes / 1024) + ' KB).'); } catch (e) { bt.disabled = false; bt.textContent = 'Download all hotel data'; $('#xBkErr').textContent = e.message; } }
async function xZipEntry(buf, name) {
  const v = new DataView(buf), u8 = new Uint8Array(buf); let e = -1; for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; } if (e < 0) throw new Error('That is not a .zip file.');
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
  for (let i = 0; i < n; i++) { const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true), nm = new TextDecoder().decode(u8.slice(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    if (nm !== name) continue; const lnl = v.getUint16(off + 26, true), lxl = v.getUint16(off + 28, true), data = u8.slice(off + 30 + lnl + lxl, off + 30 + lnl + lxl + csize);
    if (method === 0) return new TextDecoder().decode(data); if (method === 8 && typeof DecompressionStream === 'function') { const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')); return await new Response(s).text(); } throw new Error('This browser cannot open a compressed .zip. Unzip it and choose hotel-backup.json.'); }
  throw new Error('That .zip has no hotel-backup.json inside. Choose the .zip made by "Download all hotel data".');
}
async function xRsFile(f) {
  const out = $('#xRsOut'); out.innerHTML = '<p class="hint">Reading…</p>';
  try { const buf = await xFile(f); const txt = new Uint8Array(buf, 0, 2)[0] === 0x50 ? await xZipEntry(buf, 'hotel-backup.json') : new TextDecoder().decode(buf); X.rs = txt;
    const r = await api('/op', { op: 'restorePreview', a: { json: txt } }), s = r.summary;
    out.innerHTML = `<div class="xprev"><h3>${esc(r.name || 'This backup')}</h3><p class="hint">Made ${esc(String(r.created).slice(0, 16).replace('T', ' '))}</p><table><tr><th>What</th><th class="num">How many</th></tr>${[['Rooms', s.rooms], ['Room types', s.roomTypes], ['Rates and restrictions', s.rateLines], ['Reservations', s.reservations], ['Folio lines', s.folioLines], ['Payments', s.payments], ['Companies', s.companies], ['Groups', s.groups], ['Members', s.members], ['Guest profiles', s.guestProfiles], ['History lines', s.history]].map(x => `<tr><td>${x[0]}</td><td class="num">${x[1]}</td></tr>`).join('')}</table>${(r.warnings || []).length ? `<p class="hint">Notes: ${r.warnings.map(esc).join(' ')}</p>` : ''}<p>The hotel's setup, rooms and rates in this hotel will be replaced by the ones in the file. Logins stay as they are.</p><button class="btn blue" data-xa="rsRun">Restore now</button> <button class="btn" data-xa="rsCancel">Cancel</button><div class="err" id="xRsErr"></div></div>`;
  } catch (e) { out.innerHTML = `<div class="err">${esc(e.message)}</div>`; X.rs = null; }
}
async function xRsRun() { const b = $('[data-xa=rsRun]'); b.disabled = true; b.textContent = 'Restoring…'; try { const r = await api('/op', { op: 'restoreRun', a: { json: X.rs } }); X.rs = null; await refresh(); toast('Restored ' + r.summary.reservations + ' reservations.'); view.name = 'setup'; view.setup = 'backup'; render(); } catch (e) { b.disabled = false; b.textContent = 'Restore now'; $('#xRsErr').textContent = e.message; } }

/* ----- import wizard ----- */
async function xImpStart() {
  if (X.keepUntil > Date.now() && X.imp) return xImpDraw();   // a refresh redrew the page: keep the wizard where it was
  await run(async () => {
    if (!boss()) return xBox('<div class="card"><p>Only the owner or a manager can import data.</p></div>');
    const info = await api('/import/info'); X.imp = { info, step: 1, kind: 'guests', preset: 'generic', file: '', text: '', headers: [], sample: [], map: {}, order: 'mdy', nameOrder: 'firstlast', skipDup: true, overbook: false, defaultType: '', typeMap: {}, pre: null, result: null }; xImpDraw();
  });
}
const KIND = { guests: ['Guests and profiles', 'Names, phones, e-mails and addresses of past guests. They are found with the Find box and can start a new reservation.'], reservations: ['Future reservations', 'Bookings that have not arrived yet. Each keeps the other system\'s confirmation number as "Old confirmation #".'], companies: ['Companies', 'Companies and travel agents, so they can be picked on reservations.'] };
function xImpDraw(msg) {
  const I = X.imp; if (!I) return; if (I.step !== 1) X.pendingMsg = ''; msg = msg || X.pendingMsg || ''; const info = I.info;
  const hist = info.history.length ? `<div class="card"><h2>Recent imports</h2><div class="wrap"><table><tr><th>When</th><th>What</th><th>File</th><th class="num">Added</th><th></th></tr>${info.history.map(h => `<tr><td>${esc(stamp(h.at))}</td><td>${esc((KIND[h.kind] || [h.kind])[0])}</td><td>${esc(h.file)}</td><td class="num">${h.created}</td><td>${h.undone ? `<span class="hint">Undone (${esc(h.undoNote)})</span>` : `<button class="btn sm red" data-xa="impUndo" data-id="${h.id}">Undo this import</button>`}</td></tr>`).join('')}</table></div></div>` : '';
  const steps = ['Choose file', 'Match columns', 'Check', 'Done'], bar = `<div class="xsteps">${steps.map((s, i) => `<span class="${I.step === i + 1 ? 'on' : I.step > i + 1 ? 'past' : ''}">${i + 1}. ${s}</span>`).join('')}</div>`;
  let body = '';
  if (I.step === 1) body = `<div class="card"><h2>What are you importing?</h2><div class="segc xkind" role="group">${Object.entries(KIND).map(([k, v]) => `<button type="button" data-xa="impKind" data-k="${k}" class="${I.kind === k ? 'on' : ''}">${v[0]}</button>`).join('')}</div><p class="hint">${esc(KIND[I.kind][1])}</p>
    <label>Where did the file come from?<select id="xi_preset">${info.presets.map(p => `<option value="${p.id}" ${p.id === I.preset ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label><p class="hint" id="xi_hint">${esc((info.presets.find(p => p.id === I.preset) || {}).hint)}</p>
    <label class="filebtn xfile">${I.file ? esc(I.file) + ' (choose another)' : 'Choose the CSV file'}<input type="file" id="xi_file" accept=".csv,.txt,text/csv" data-xchange="impFile"></label><p class="hint">Export the list from the other system as CSV (a spreadsheet saved as "CSV"). Up to ${info.limits[I.kind]} rows at a time. Nothing is saved until you press Import.</p><div class="err" id="xi_err"></div></div>${hist}`;
  else if (I.step === 2) {
    const fields = I.info.fields[I.kind], hs = I.headers; body = `<div class="card"><h2>Match the columns</h2><p class="hint">${I.rows} rows in <b>${esc(I.file)}</b>. We matched what we could. Change any line that is wrong. A column you do not need can stay on "Do not import".</p><table class="xmap"><tr><th>Our field</th><th>Column in your file</th><th>Example</th></tr>${fields.map(f => `<tr><td>${esc(f.label)}${f.need ? ' <span class="badge r">needed</span>' : ''}</td><td><select data-xmap="${f.k}"><option value="-1">Do not import</option>${hs.map((h, i) => `<option value="${i}" ${I.map[f.k] === i ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></td><td class="hint">${esc(I.map[f.k] >= 0 ? (I.sample[0] || [])[I.map[f.k]] || '' : '')}</td></tr>`).join('')}</table>
    ${I.kind !== 'companies' ? `<div class="grid"><label class="c6">A full name looks like<select id="xi_nameOrder"><option value="firstlast" ${I.nameOrder === 'firstlast' ? 'selected' : ''}>Mary Smith (first name first)</option><option value="lastfirst" ${I.nameOrder === 'lastfirst' ? 'selected' : ''}>Smith Mary (last name first)</option></select></label><label class="c6">Dates like 05/06/2027 mean<select id="xi_order"><option value="mdy" ${I.order === 'mdy' ? 'selected' : ''}>May 6 (month first)</option><option value="dmy" ${I.order === 'dmy' ? 'selected' : ''}>June 5 (day first)</option></select></label></div>` : ''}
    ${I.kind === 'reservations' ? `<label>If the file has no room type, use<select id="xi_defaultType"><option value="">(nothing: every row needs a room type)</option>${info.types.map(t => `<option value="${esc(t.code)}" ${I.defaultType === t.code ? 'selected' : ''}>${esc(t.code)} · ${esc(t.name)}</option>`).join('')}</select></label><label class="chk"><input type="checkbox" id="xi_overbook" ${I.overbook ? 'checked' : ''}>Import even when no room is left (overbook)</label>` : ''}
    <label class="chk"><input type="checkbox" id="xi_skipDup" ${I.skipDup ? 'checked' : ''}>Skip ${I.kind === 'reservations' ? 'confirmations' : I.kind === 'companies' ? 'companies' : 'guests'} that are already here (duplicates)</label><div class="err" id="xi_err"></div><div class="bar"><button class="btn" data-xa="impBack">Back</button><button class="btn blue" data-xa="impCheck">Check the file</button></div></div>`;
  } else if (I.step === 3) {
    const p = I.pre; body = `<div class="card"><h2>Check before importing</h2><div class="xsum"><div class="ok"><b>${p.ok}</b><span>ready to import</span></div><div class="sk"><b>${p.skipped}</b><span>skipped</span></div><div class="er"><b>${p.errors}</b><span>with a problem</span></div></div>
    ${p.unknownTypes.length ? `<h3>Room types we do not know</h3><p class="hint">Say which of our room types each one is.</p><table class="xmap">${p.unknownTypes.map(u => `<tr><td>${esc(u.value)} <span class="hint">(${u.count} row${u.count > 1 ? 's' : ''})</span></td><td><select data-xtype="${esc(u.value)}"><option value="">Pick one of ours…</option>${info.types.map(t => `<option value="${esc(t.code)}" ${I.typeMap[u.value] === t.code ? 'selected' : ''}>${esc(t.code)} · ${esc(t.name)}</option>`).join('')}</select></td></tr>`).join('')}</table><div class="bar"><button class="btn blue" data-xa="impCheck">Check again</button></div>` : ''}
    ${p.problems.length ? `<h3>Rows with something to know</h3><div class="wrap xprob"><table><tr><th>Row</th><th>Guest</th><th></th><th>What</th></tr>${p.problems.map(x => `<tr><td>${x.line}</td><td>${esc(x.name)}</td><td><span class="badge ${x.level === 'error' ? 'r' : x.level === 'skip' ? 's' : 'a'}">${x.level === 'error' ? 'Problem' : x.level === 'skip' ? 'Skipped' : 'Check'}</span></td><td>${esc(x.msgs)}</td></tr>`).join('')}</table></div>${p.problemsMore ? `<p class="hint">and ${p.problemsMore} more.</p>` : ''}` : '<p class="okmsg">No problems found.</p>'}
    ${p.sample.length ? `<h3>First rows that will be imported</h3><div class="wrap"><table><tr>${Object.keys(p.sample[0]).filter(k => p.sample.some(r => r[k] !== '' && r[k] != null)).map(k => `<th>${esc(k)}</th>`).join('')}</tr>${p.sample.map(r => `<tr>${Object.keys(p.sample[0]).filter(k => p.sample.some(q => q[k] !== '' && q[k] != null)).map(k => `<td>${esc(k === 'rate' ? money(r[k]) : r[k])}</td>`).join('')}</tr>`).join('')}</table></div>` : ''}
    <div class="err" id="xi_err"></div><div class="bar"><button class="btn" data-xa="impBack">Back</button><button class="btn blue" data-xa="impRun" ${p.ok ? '' : 'disabled'}>Import ${p.ok} ${p.ok === 1 ? 'row' : 'rows'}</button></div></div>`;
  } else { const r = I.result; body = `<div class="card ok"><h2>Imported ${r.created}</h2><p>${r.created} ${r.created === 1 ? 'row was' : 'rows were'} added${r.skipped ? ', ' + r.skipped + ' skipped' : ''}${r.errors ? ', ' + r.errors + ' had a problem and were left out' : ''}.</p>${r.problems.length ? `<div class="wrap xprob"><table><tr><th>Row</th><th>Guest</th><th>What</th></tr>${r.problems.map(x => `<tr><td>${x.line}</td><td>${esc(x.name)}</td><td>${esc(x.msgs)}</td></tr>`).join('')}</table></div>` : ''}<p class="hint">Changed your mind? Undo removes what this import added and nobody has used yet.</p><div class="bar"><button class="btn red" data-xa="impUndo" data-id="${r.importId}">Undo this import</button><button class="btn blue" data-xa="impAgain">Import another file</button></div></div>`; }
  xBox((msg ? `<p class="okmsg">${esc(msg)}</p>` : '') + bar + body);
  if (typeof saImpAfter === 'function') saImpAfter();   // SET-UP AI HELPERS (setupai.js): plain help around this wizard; it changes nothing the import writes
}
function xImpOpts() { const I = X.imp, g = id => document.getElementById(id); if (g('xi_nameOrder')) I.nameOrder = g('xi_nameOrder').value; if (g('xi_order')) I.order = g('xi_order').value; if (g('xi_defaultType')) I.defaultType = g('xi_defaultType').value; if (g('xi_overbook')) I.overbook = g('xi_overbook').checked; if (g('xi_skipDup')) I.skipDup = g('xi_skipDup').checked; document.querySelectorAll('[data-xmap]').forEach(s => { I.map[s.dataset.xmap] = Number(s.value); }); document.querySelectorAll('[data-xtype]').forEach(s => { if (s.value) I.typeMap[s.dataset.xtype] = s.value; }); }
const xImpArgs = () => { const I = X.imp; return { kind: I.kind, text: I.text, preset: I.preset, map: I.map, order: I.order, nameOrder: I.nameOrder, skipDup: I.skipDup, overbook: I.overbook, defaultType: I.defaultType, typeMap: I.typeMap, file: I.file }; };
async function xImpFile(f) {
  const I = X.imp, er = $('#xi_err'); er.textContent = ''; try { const text = await xText(f); const h = await api('/op', { op: 'importHeaders', a: { kind: I.kind, text, preset: I.preset } }); Object.assign(I, { text, file: f.name, headers: h.headers, sample: h.sample, rows: h.rows, map: h.map, typeMap: {}, pre: null, step: 2 }); xImpDraw(); } catch (e) { er.textContent = e.message; }
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-xa]'); if (!el) return; e.preventDefault(); const a = el.dataset.xa;
  try {
    if (a === 'pcSend') { const r = ED.r; const to = prompt('Send the pre-check-in link to this e-mail address:', r.email || ''); if (!to) return; const x = await op('pcSend', { id: r.id, to }); await refresh(); toast('Link e-mailed to ' + x.to + '.'); const f = S.res.find(q => q.id === r.id); if (f) { ED.r = JSON.parse(JSON.stringify(f)); drawRes(); } return; }
    if (a === 'pcCopy') { const x = await op('pcSend', { id: ED.r.id, copy: true }); try { await navigator.clipboard.writeText(x.url); toast('Link copied. Paste it into a text message.'); } catch (z) { prompt('Copy this link and send it to the guest:', x.url); } return; }
    if (a === 'pcView') return xPcView();
    if (a === 'pcClose') { const m = $('#xpcm'); if (m) m.remove(); return; }
    if (a === 'pcShow') { const k = el.dataset.kind, f = await api('/pcfile?id=' + ED.r.id + '&kind=' + k); $('#xpic_' + k).innerHTML = `<img class="xpimg" src="${f.dataUrl}" alt="${k === 'id' ? 'ID photo' : 'Signature'}">`; return; }
    if (a === 'pcClear') { if (!confirm('Remove this ' + (el.dataset.kind === 'id' ? 'ID photo' : 'signature') + ' from the reservation?')) return; await op('pcClear', { id: ED.r.id, kind: el.dataset.kind }); await refresh(); const m = $('#xpcm'); if (m) m.remove(); const f = S.res.find(q => q.id === ED.r.id); if (f) { ED.r = JSON.parse(JSON.stringify(f)); drawRes(); } toast('Removed.'); return; }
    if (a === 'profBook') { const p = X.profiles[+el.dataset.i]; openNew('new'); Object.assign(ED.r, { last: p.last, first: p.first || '', phone: p.phone || '', email: p.email || '', addr1: p.addr1 || '', city: p.city || '', state: p.state || '', zip: p.zip || '', country: p.country || ED.r.country, guestId: ED.r.guestId || '' }); drawRes(); return; }
    if (a === 'bkDownload') return xBkDownload();
    if (a === 'bkNightly') return run(async () => { const r = await api('/backup/nightly?day=' + encodeURIComponent(el.dataset.day)); xSave(r.name, 'application/zip', r.zip); toast('Downloaded ' + r.name); });
    if (a === 'rsRun') return xRsRun(); if (a === 'rsCancel') { X.rs = null; $('#xRsOut').innerHTML = ''; return; }
    if (!X.imp) return; const I = X.imp;
    if (a === 'impKind') { X.pendingMsg = ''; I.kind = el.dataset.k; I.text = ''; I.file = ''; return xImpDraw(); }
    if (a === 'impBack') { xImpOpts(); I.step = Math.max(1, I.step - 1); return xImpDraw(); }
    if (a === 'impAgain') { X.imp = null; return xImpStart(); }
    if (a === 'impCheck') { xImpOpts(); const er = () => $('#xi_err'); try { const r = await api('/op', { op: 'importPreview', a: xImpArgs() }); I.pre = r; I.step = 3; xImpDraw(); } catch (x) { if (er()) er().textContent = x.message; else toast(x.message, true); } return; }
    if (a === 'impRun') { xImpOpts(); el.disabled = true; el.textContent = 'Importing…'; try { I.result = await api('/op', { op: 'importRun', a: xImpArgs() }); I.step = 4; I.info = await api('/import/info'); if (I.kind !== 'guests') { X.keepUntil = Date.now() + 4000; await refresh(); } xImpDraw(); } catch (x) { el.disabled = false; el.textContent = 'Import'; $('#xi_err').textContent = x.message; } return; }
    if (a === 'impUndo') { if (!confirm('Undo this import? What it added and nobody has used yet will be removed.')) return; const r = await api('/op', { op: 'importUndo', a: { id: +el.dataset.id } }); X.pendingMsg = 'Undone: ' + r.removed + ' removed' + (r.kept.length ? '. Kept because they are in use: ' + r.kept.join('; ') : '.'); I.step = 1; X.keepUntil = Date.now() + 4000; await refresh(); I.info = await api('/import/info'); xImpDraw(); return; }
  } catch (x) { toast(x.message, true); }
});
document.addEventListener('change', async e => {
  const el = e.target; if (el.id === 'xi_preset' && X.imp) { X.imp.preset = el.value; const h = (X.imp.info.presets.find(p => p.id === el.value) || {}).hint; if ($('#xi_hint')) $('#xi_hint').textContent = h || ''; return; }
  if (el.dataset && el.dataset.xchange === 'impFile' && el.files[0]) return xImpFile(el.files[0]);
  if (el.dataset && el.dataset.xchange === 'rsFile' && el.files[0]) return xRsFile(el.files[0]);
});
