// Hotel Desk: Catch up from a report (owner and managers). Create → "Catch up from a report (AI)".
// 1. Take a photo of the old system's in-house list or paper log, or paste the text of a report.  2. The AI PC (or plain rules) turns it into rows.
// 3. The manager fixes the rows and ticks the ones to add.  4. "Add" makes each reservation, checks it in and posts what was paid, using the
// ordinary operations one row at a time (so the hotel's rules still apply, and a row that fails does not stop the others).
// A guest who arrived before today is added from today (Hotel Desk cannot make a stay that starts in the past): the old arrival goes in the notes.
// Server side: cloud/src/hotel-catchup.js. Loaded after aicheckin.js (uses aiShrink, wcBtn).
'use strict';
const CU = { rows: [], img: '', busy: false };
const cuOn = () => !!S && !!S.me && (S.me.master || ['owner', 'manager'].includes(S.me.role));
function cuOpen() {
  if (!cuOn()) return; Object.assign(CU, { rows: [], img: '', busy: false });
  $('#modal').innerHTML = `<div class="mback"><div class="mbox wide" id="cuBox"><div class="mtitle">Catch up from a report</div><div class="xbody" id="cuBody">${cuStep1()}</div></div></div>`;
}
const cuStep1 = msg => `<p class="hint">For guests who are staying now but are not in Hotel Desk yet. Take a photo of the old system's in-house list or the paper log, or copy the report's text and paste it below. The AI makes a list for you to check. <b>Nothing is added until you press Add.</b></p>
  <div class="aipick">${typeof wcBtn === 'function' ? wcBtn('cu', 'blue') : ''}<label class="btn blue">📷 Photo of the report<input id="cuFile" type="file" accept="image/*" capture="environment" hidden></label><label class="aigal">or choose a picture<input id="cuFile2" type="file" accept="image/*" hidden></label></div>
  <div id="cuPrev">${CU.img ? `<img class="aithumb" src="${CU.img}" alt="The report photo">` : ''}</div>
  <label class="aitxt">…or paste the report here<textarea id="cuText" rows="6" maxlength="12000" placeholder="177  SMITH, JOHN   12/01  12/08   50.00   350.01  CASH"></textarea></label>
  <div class="err" id="cuErr" role="alert">${esc(msg || '')}</div>
  <div class="mfoot"><button type="button" class="btn" data-act="closeModal">Cancel</button><button type="button" class="btn green" data-cu="read" id="cuGo">Read and make the list</button></div>`;
async function cuPick(file) { if (!file) return; CU.img = await aiShrink(file); const p = $('#cuPrev'); if (p) p.innerHTML = `<img class="aithumb" src="${CU.img}" alt="The report photo">`; }
async function cuRead() {
  if (CU.busy) return; const text = ($('#cuText') || {}).value || ''; if (!CU.img && !text.trim()) { $('#cuErr').textContent = 'Take a photo of the report, or paste its text.'; return; }
  CU.busy = true; const go = $('#cuGo'); go.disabled = true; go.textContent = 'Reading… (up to two minutes)';
  try { const j = await api('/ai/catchup', { image: CU.img || undefined, text }); CU.busy = false; if (!j.ok) { $('#cuBody').innerHTML = cuStep1(j.error); return; }
    CU.rows = (j.rows || []).map(r => ({ ...r, on: !r.notes.length, rate: r.rate ? (r.rate / 100).toFixed(2) : '', paid: r.paid ? (r.paid / 100).toFixed(2) : '', done: '', err: '' })); CU.bdate = j.bdate; cuTable(j.how); }
  catch (e) { CU.busy = false; $('#cuBody').innerHTML = cuStep1(e.message); }
}
function cuTable(how) {
  const pays = S.config.codes.filter(k => ['CASH', 'CRED'].includes(k.type) && !['GR', 'PO'].includes(k.code)), B0 = CU.bdate || B();
  const cell = (i, k, w, extra) => `<input data-cui="${i}" data-cuk="${k}" value="${esc(CU.rows[i][k] || '')}" style="width:${w}" ${extra || ''}>`;
  $('#cuBody').innerHTML = (CU.rows.length ? `<p class="hint">${CU.rows.length} line${CU.rows.length === 1 ? '' : 's'} read${how === 'rules' ? ' (by plain rules: the AI PC was not used)' : ''}. Check each line against the report and fix anything wrong. Lines with a yellow note are not ticked. Guests who arrived before ${esc(dshort(B0))} are added from today; the old arrival date goes in the notes.</p>
    <div class="wrap"><table class="cutbl"><tr><th>Add</th><th>Room</th><th>Last name</th><th>First</th><th>Arrived</th><th>Leaves</th><th>Rate / night</th><th>Paid</th><th>Paid how</th><th></th></tr>
    ${CU.rows.map((r, i) => `<tr class="${r.done ? 'cudone' : ''}"><td>${r.done ? '✔' : `<input type="checkbox" data-cui="${i}" data-cuk="on" ${r.on ? 'checked' : ''}>`}</td><td>${cell(i, 'room', '60px')}</td><td>${cell(i, 'last', '120px')}</td><td>${cell(i, 'first', '90px')}</td><td>${cell(i, 'arrive', '130px', 'type="date"')}</td><td>${cell(i, 'depart', '130px', 'type="date"')}</td><td>${cell(i, 'rate', '70px', 'inputmode="decimal" placeholder="standard"')}</td><td>${cell(i, 'paid', '70px', 'inputmode="decimal"')}</td>
      <td><select data-cui="${i}" data-cuk="method"><option value="">—</option>${pays.map(k => `<option value="${esc(k.code)}" ${k.code === r.method ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select></td><td class="cunote">${r.done ? '<span class="asok">' + esc(r.done) + '</span>' : r.err ? '<span class="err">' + esc(r.err) + '</span>' : (r.notes || []).map(n => `<span class="ainote">${esc(n)}</span>`).join('')}</td></tr>`).join('')}</table></div>` : '<p class="err">No guest lines could be read. Try a sharper photo, or paste the text instead.</p>')
    + `<div class="mfoot"><button type="button" class="btn" data-act="closeModal">Close</button><button type="button" class="btn" data-cu="back">Start again</button>${CU.rows.some(r => !r.done) ? `<button type="button" class="btn green" data-cu="add" id="cuAdd">Add the ticked guests</button>` : ''}</div>`;
}
async function cuAdd() {
  if (CU.busy) return; const list = CU.rows.map((r, i) => [r, i]).filter(([r]) => r.on && !r.done); if (!list.length) return toast('Tick the guests to add.', true);
  if (!confirm('Add ' + list.length + ' guest' + (list.length === 1 ? '' : 's') + ' to Hotel Desk and check them in?')) return;
  CU.busy = true; const btn = $('#cuAdd'); if (btn) { btn.disabled = true; btn.textContent = 'Adding…'; } const B0 = B();
  for (const [r] of list) {
    r.err = ''; try {
      const room = S.config.rooms.find(x => String(x.no) === String(r.room).trim()); if (!room) throw new Error('Pick a room that exists.'); if (!String(r.last || '').trim()) throw new Error('Type the last name.');
      if (!r.depart || r.depart <= B0) throw new Error('The leaving date must be after today.');
      const early = r.arrive && r.arrive < B0, arrive = early || !r.arrive ? B0 : r.arrive, rate = String(r.rate || '').trim() === '' ? '' : Math.round(parseFloat(r.rate) * 100);
      if (rate !== '' && !(rate >= 0)) throw new Error('Check the rate.');
      const x = await op('resSave', { otaOk: true, last: r.last.trim(), first: (r.first || '').trim(), arrive, depart: r.depart, type: room.type, room: room.no, source: 'Walk-In', ...(rate !== '' ? { rate } : {}), notes: 'Added from the old report' + (early ? '; arrived ' + r.arrive + ' in the old system' : '') });
      if (arrive <= B0) await op('checkIn', { id: x.id, dirtyOk: true, otaOk: true });
      const paid = Math.round(parseFloat(r.paid || '0') * 100);
      if (paid > 0) { if (!r.method) throw new Error('Reservation made, but pick how it was paid to post the ' + money(paid) + ' (open the folio).'); await op('post', { res: x.id, kind: 'payment', code: r.method, amount: paid, comment: 'From the old report' + (r.arrive ? ' (stay from ' + r.arrive + ')' : '') }); }
      r.done = 'Added' + (arrive <= B0 ? ' and checked in' : '') + (paid > 0 ? ', paid ' + money(paid) : '');
    } catch (e) { r.err = e.cancelled ? 'Stopped.' : e.message; }
  }
  CU.busy = false; await refresh(); cuTable(); const ok = list.filter(([r]) => r.done).length; toast(ok + ' of ' + list.length + ' added.' + (ok < list.length ? ' Check the red notes.' : ''), ok < list.length);
}
document.addEventListener('change', e => {
  const t = e.target; if (!t) return;
  if (t.id === 'cuFile' || t.id === 'cuFile2') return run(() => cuPick(t.files[0]));
  if (t.dataset && t.dataset.cui != null) { const r = CU.rows[+t.dataset.cui]; if (r) r[t.dataset.cuk] = t.type === 'checkbox' ? t.checked : t.value; }
});
document.addEventListener('input', e => { const t = e.target; if (t && t.dataset && t.dataset.cui != null && t.type !== 'checkbox') { const r = CU.rows[+t.dataset.cui]; if (r) r[t.dataset.cuk] = t.value; } });
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-cu]'); if (!el) return; e.preventDefault(); const a = el.dataset.cu;
  if (a === 'open') return typeof lvGate === 'function' ? lvGate(cuOpen) : cuOpen();   // setupguide.js: a private hotel that is not live is warned before its first check-in
  if (a === 'read') return run(cuRead);
  if (a === 'add') return run(cuAdd);
  if (a === 'back') { CU.rows = []; CU.img = ''; $('#cuBody').innerHTML = cuStep1(); }
});
