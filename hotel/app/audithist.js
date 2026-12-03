// Hotel Desk: Night Audit History (Dec 2026). Run menu -> "Night Audit History". Server side: cloud/src/hotel-audithist.js.
// Newest night first. Two buttons per night: Print paperwork (the saved pack, exactly as it was saved) and Print guest folios
// (every guest in house that night or checked out that day, each folio as it stood at the end of that night, one per page).
// Buttons here use data-ah="..." so the main click handler never sees them. Owner, manager and night auditor only.
'use strict';
const AH = { rows: null };
const ahCan = () => typeof canAudit === 'function' && canAudit();
const ahMoney = c => c < 0 ? '(' + money(-c) + ')' : money(c);
function ahWin(body) { return `<div class="mback" id="ahwin"><div class="mwin" role="dialog" aria-label="Night Audit History" style="width:min(980px,96vw);max-height:92vh;overflow:auto;background:var(--panel,#fff);padding:16px 18px;border-radius:10px"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h2 style="margin:0">Night Audit History</h2><button type="button" class="btn sm" data-ah="close">Close</button></div><p style="margin:6px 0 12px;color:#555">Every night audit, newest first. The paperwork is what was saved when the audit ran.</p>${body}</div></div>`; }
function ahTable() {
  const L = AH.rows; if (!L) return '<p>Loading…</p>'; if (!L.length) return '<p>No night audit has been run yet.</p>';
  return `<table class="rt" id="ahTable"><tr><th>Night</th><th>Run by</th><th>Run at</th><th class="num">Rooms sold</th><th class="num">Room revenue</th><th></th></tr>${L.map(x => `<tr data-night="${esc(x.date)}"><td><b>${esc(dshort(x.date))}</b></td><td>${esc(x.by)}</td><td>${x.at ? esc(stamp(x.at)) : ''}</td><td class="num">${x.sold}</td><td class="num">${ahMoney(x.roomRev)}</td><td style="white-space:nowrap"><button type="button" class="btn sm blue" data-ah="paper" data-d="${esc(x.date)}">Print paperwork</button> <button type="button" class="btn sm" data-ah="folios" data-d="${esc(x.date)}">Print guest folios</button>${x.pack ? '' : ' <span style="color:#888">(old night: paperwork is worked out again)</span>'}</td></tr>`).join('')}</table>`;
}
async function ahOpen() {
  if (!ahCan()) return; AH.rows = null; $('#modal').innerHTML = ahWin(ahTable());
  const r = await op('auditHistory', { limit: 400 }); AH.rows = r.rows; if ($('#ahwin')) $('#modal').innerHTML = ahWin(ahTable());
}
// The ONE place that turns a folio into print HTML. When the new folio print (print.js, folioPrintHtml) is merged, call it from here.
function ahFolioHtml(f, date) {
  const r = f.res;
  return letterHead() + `<h2>Guest Folio</h2><p>Balance as it stood at the end of ${esc(dlong(date))}</p><p><b>${esc(gname(r))}</b><br>${esc([r.addr1, r.city, r.state, r.zip].filter(Boolean).join(', '))}<br>Room ${esc(r.room)} · ${dshort(r.arrive)} to ${dshort(r.depart)} · Conf. # ${esc(r.conf)}${r.company ? '<br>' + esc(r.company) : ''}</p>` + folioTable({ lines: f.lines, balance: f.balance }) + '<p style="margin-top:30px">Guest signature: ______________________________________</p>';
}
async function ahPaper(d) {
  const R = await api('/report?name=auditpack&from=' + encodeURIComponent(d));
  printHtml('<div class="docw">' + sheet(R.title, docHtml(R), { date: d }) + '</div>');
}
async function ahFolios(d) {
  const r = await op('auditFolios', { date: d });
  if (!r.folios.length) return toast('No guest was in house that night.');
  printHtml(r.folios.map((f, i) => `<div style="${i < r.folios.length - 1 ? 'page-break-after:always;break-after:page' : ''}">${ahFolioHtml(f, d)}</div>`).join(''));
  if (r.more) toast('Only the first ' + r.folios.length + ' folios were printed.');
}
document.addEventListener('click', e => {
  const g = e.target.closest('[data-nf=go][data-ref^="auditpack:"]');   // the bell line "Night audit for ... ran automatically": open that night's paperwork
  if (g) { e.preventDefault(); const d = g.dataset.ref.slice(10); $('#modal').innerHTML = ''; if (/^\d{4}-\d{2}-\d{2}$/.test(d)) run(() => ahPaper(d)); return; }
  const el = e.target.closest('[data-ah]'); if (!el) return; e.preventDefault(); const a = el.dataset.ah;
  if (a === 'open') return run(ahOpen);
  if (a === 'close') { $('#modal').innerHTML = ''; return; }
  if (a === 'paper') return run(() => ahPaper(el.dataset.d));
  if (a === 'folios') return run(() => ahFolios(el.dataset.d));
});
