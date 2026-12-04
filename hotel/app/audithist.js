// Hotel Desk: Night Audit History (Dec 2026). Run menu -> "Night Audit History". Server side: cloud/src/hotel-audithist.js.
// Newest night first. Two buttons per night: Print paperwork (the saved pack, exactly as it was saved) and Print guest folios
// (every guest in house that night or checked out that day, each folio as it stood at the end of that night, one per page).
// Buttons here use data-ah="..." so the main click handler never sees them. Owner, manager and night auditor only.
'use strict';
const AH = { rows: null };
const ahCan = () => typeof canAudit === 'function' && canAudit();
const ahMoney = c => c < 0 ? '(' + money(-c) + ')' : money(c);
function ahWin(body) { return `<div class="mback" id="ahwin"><div class="mwin" role="dialog" aria-label="Night Audit History" style="width:min(980px,96vw);max-height:92vh;overflow:auto;background:var(--panel,#fff);padding:16px 18px;border-radius:10px"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h2 style="margin:0">Night Audit History</h2><button type="button" class="btn sm" data-ah="close">Close</button></div><p style="margin:6px 0 12px;color:#555">Every night audit, newest first. The paperwork is what was saved when the audit ran.</p>${ahMailBox()}${body}</div></div>`; }
function ahTable() {
  const L = AH.rows; if (!L) return '<p>Loading…</p>'; if (!L.length) return '<p>No night audit has been run yet.</p>';
  return `<table class="rt" id="ahTable"><tr><th>Night</th><th>Run by</th><th>Run at</th><th class="num">Rooms sold</th><th class="num">Room revenue</th><th></th></tr>${L.map(x => `<tr data-night="${esc(x.date)}"><td><b>${esc(dshort(x.date))}</b></td><td>${esc(x.by)}</td><td>${x.at ? esc(stamp(x.at)) : ''}</td><td class="num">${x.sold}</td><td class="num">${ahMoney(x.roomRev)}</td><td style="white-space:nowrap"><button type="button" class="btn sm blue" data-ah="paper" data-d="${esc(x.date)}">Print paperwork</button> <button type="button" class="btn sm" data-ah="folios" data-d="${esc(x.date)}">Print guest folios</button> <button type="button" class="btn sm" data-ah="rview" data-d="${esc(x.date)}">View report</button> <button type="button" class="btn sm" data-ah="rmail" data-d="${esc(x.date)}">E-mail report</button>${x.pack ? '' : ' <span style="color:#888">(old night: paperwork is worked out again)</span>'}</td></tr>`).join('')}</table>`;
}
// The nightly report e-mail (Dec 4): after every night audit the Night Audit report (rooms, sales, receipts by clerk, misc charges,
// edits, room status, guests) goes to these addresses. "E-mail report" on a night sends it again (to the saved addresses or one typed).
function ahMailBox() {
  const v = (S.config && S.config.auditMail) || '', own = S.me && (S.me.role === 'owner' || S.me.role === 'manager');
  return `<div id="ahMail" style="border:1px solid #d6dbe1;border-radius:8px;padding:10px 12px;margin:0 0 12px;background:#fafbfc"><b>Nightly report by e-mail</b><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px">
    <input id="ah_to" value="${esc(v)}" placeholder="gm@example.com, manager@example.com" style="flex:1;min-width:260px" ${own ? '' : 'disabled'}>${own ? '<button type="button" class="btn sm blue" data-ah="msave">Save</button>' : ''}</div>
    <div class="hint" style="margin-top:4px">${v ? 'After each night audit the report goes to: <b>' + esc(v) + '</b>.' : 'No address yet: type up to 5 e-mail addresses (comma between them) and click Save.'}</div></div>`;
}
async function ahMailSave() {
  const v = $('#ah_to').value.trim(); await op('configSave', { config: { auditMail: v } }); S.config.auditMail = v; await refresh().catch(() => {}); toast(v ? 'The night audit report will go to ' + v + ' after each audit.' : 'The nightly report e-mail is off.');
  if ($('#ahwin')) $('#modal').innerHTML = ahWin(ahTable());
}
async function ahMailSend(d) {
  const saved = (S.config && S.config.auditMail) || '', to = prompt('Send the night audit report for ' + dshort(d) + ' to:', saved); if (to === null || !to.trim()) return;
  const r = await op('auditMailSend', { date: d, to: to.trim() }); toast(r.mailSent === false ? 'The e-mail could not be sent. Check the e-mail settings.' : 'Report for ' + dshort(d) + ' sent to ' + to.trim() + '.', r.mailSent === false);
}
async function ahReportView(d) { const r = await op('auditMailPreview', { date: d }); const w = window.open('', '_blank'); if (w) { w.document.write('<!doctype html><title>Night Audit ' + esc(d) + '</title>' + r.html); w.document.close(); } else toast('Allow pop-ups to see the report.', true); }
async function ahOpen() {
  if (!ahCan()) return; AH.rows = null; $('#modal').innerHTML = ahWin(ahTable());
  const r = await op('auditHistory', { limit: 400 }); AH.rows = r.rows; if ($('#ahwin')) $('#modal').innerHTML = ahWin(ahTable());
}
// The ONE place that turns a folio into print HTML: the same printed folio the desk gets (print.js, folioPrintHtml), with one line on top saying which night it is.
function ahFolioHtml(f, date) {
  return `<p class="ah-asof" style="margin:0 0 8px;font:11px Arial,Helvetica,sans-serif;color:#000">Folio as it stood at the end of ${esc(dlong(date))}</p>` + folioPrintHtml(f);
}
async function ahPaper(d) {
  const R = await api('/report?name=auditpack&from=' + encodeURIComponent(d));
  printHtml('<div class="docw">' + sheet(R.title, docHtml(R), { date: d }) + '</div>');
}
async function ahFolios(d) {
  const r = await op('auditFolios', { date: d });
  if (!r.folios.length) return toast('No guest was in house that night.');
  $('#print').innerHTML = r.folios.map((f, i) => `<div style="${i < r.folios.length - 1 ? 'page-break-after:always;break-after:page' : ''}">${ahFolioHtml(f, d)}</div>`).join('');
  await pfWaitImages(); window.print();   // the logo has to be loaded before the page is printed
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
  if (a === 'msave') return run(ahMailSave);
  if (a === 'rmail') return run(() => ahMailSend(el.dataset.d));
  if (a === 'rview') return run(() => ahReportView(el.dataset.d));
});
