// Hotel Desk: the printed Guest Folio and the printed Registration Card (Letter size, black and grey, no app chrome).
// Loaded after app.js (shares S, FO, B, esc, money, dshort, mdy, stamp, t12, quote, nights, addDays, gname, policyLines, cityLineC, op, printHtml).
const pfAmt = c => c < 0 ? '(' + money(-c) + ')' : money(c);
const pfWhen = t => t ? new Date(t).toLocaleString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const pfToday = () => { const d = new Date(); return String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0') + '/' + d.getFullYear(); };
const pfLines = list => list.filter(Boolean).map(esc).join('<br>');
// The logo and e-mail of the hotel that is open NOW (S.brand). A folio opened earlier (FO.brand) is only the fallback, so it can never put another hotel's logo on paper.
const pfBrand = () => S.brand || (typeof FO !== 'undefined' && FO && FO.brand) || {};
const pfLogo = () => { const b = pfBrand(); return b.logo ? `<img class="pf-logo" src="${esc(b.logo)}" alt="">` : ''; };
const pfEmail = () => pfBrand().email || '';
const pfPolicies = () => policyLines().map(x => `<p>${esc(x)}</p>`).join('');
const pfNow = () => { const d = new Date(), z = n => String(n).padStart(2, '0'), h = d.getHours(); return z(d.getMonth() + 1) + '-' + z(d.getDate()) + '-' + d.getFullYear() + ' ' + z((h % 12) || 12) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds()) + ' ' + (h < 12 ? 'AM' : 'PM'); };
// Card payments keep only the last 4 digits (as "…7306" at the start of the comment). The print shows them masked on a second line.
function pfComment(l, r) {
  const code = (S.config.codes || []).find(k => k.code === l.code), m = /…(\d{4})/.exec(l.comment || '');
  if (m) { const rest = String(l.comment).replace(/…\d{4}\s*/, '').trim(); return (rest ? esc(rest) + '<br>' : '') + 'XXXXXXXXXXXX' + m[1]; }
  if (code && code.type === 'ROOM' && !l.comment) return esc('#' + (r.room || '') + ' ' + gname(r));
  return esc(l.comment || '');
}
function folioPrintHtml(f) {
  const r = f.res, c = S.config, lines = typeof cleanFolioLines === 'function' ? cleanFolioLines(f.lines) : f.lines, type = (c.types || []).find(t => t.code === r.type);
  const sum = []; for (const l of lines) { let s = sum.find(x => x.d === l.descr); if (!s) sum.push(s = { d: l.descr, a: 0 }); s.a += l.amount; }
  const first = lines.length ? lines[0].bdate : r.arrive, last = lines.length ? lines[lines.length - 1].bdate : r.depart;
  const kv = (k, v, b) => `<tr><td class="k">${k}</td><td${b ? ' class="b"' : ''}>${v}</td></tr>`;
  return `<div class="fol"><div class="fol-h"><div>${pfLogo()}<div class="fol-g">${pfLines([gname(r).toUpperCase(), r.addr1, r.addr2, [r.city, [r.state, r.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '), r.country && r.country !== 'United States' ? r.country : ''])}</div></div>
    <div class="fol-hot"><b class="fol-name">${esc(c.name)}</b><br>${pfLines([c.address, cityLineC(c), c.phone || c.resPhone, pfEmail()])}</div>
    <table class="fol-kv">${kv('Account:', esc(r.conf))}${kv('Date:', pfToday())}${kv('Room:', esc(r.room || '') + (r.type ? ` <small>${esc(r.type)}</small>` : ''))}${kv('Arrival Date:', mdy(r.arrive))}${kv('Departure Date:', mdy(r.depart))}${kv('Check In Time:', esc(pfWhen(r.ciAt)))}${kv('Check Out Time:', esc(pfWhen(r.coAt)))}${kv('You were checked in by:', esc(r.ciBy || ''))}${kv('You were checked out by:', esc(r.coBy || ''))}${kv('Total Balance Due:', pfAmt(f.balance), true)}</table></div>
    <table class="fol-t"><tr><th>Post Date</th><th>Description</th><th>Comment</th><th class="num">Amount</th></tr>${lines.map(l => `<tr><td>${mdy(l.bdate)}</td><td>${esc(l.descr)}</td><td>${pfComment(l, r)}</td><td class="num">${pfAmt(l.amount)}</td></tr>`).join('') || '<tr><td colspan="4">Nothing is posted yet.</td></tr>'}</table>
    ${typeof wifiPrint === 'function' && r.status === 'inhouse' ? wifiPrint(r) : ''}<div class="fol-band">Folio Summary ${mdy(first)} - ${mdy(last)}</div>
    <table class="fol-s">${sum.map(s => `<tr><td>${esc(s.d)}</td><td class="num">${pfAmt(s.a)}</td></tr>`).join('')}<tr class="rule"><td><b>Balance Due:</b></td><td class="num"><b>${pfAmt(f.balance)}</b></td></tr></table>
    <div class="fol-pol">${pfPolicies()}</div><p class="fol-sig">x______________________________________</p></div>`;
}
async function pfWaitImages() { const imgs = [...document.querySelectorAll('#print img')]; await Promise.race([Promise.all(imgs.map(i => i.complete ? 0 : new Promise(ok => { i.onload = i.onerror = ok; }))), new Promise(ok => setTimeout(ok, 2000))]); }
async function printFolio() {
  const r = FO.res; op('folioPrint', { id: r.id }).catch(() => {});
  $('#print').innerHTML = folioPrintHtml(FO); await pfWaitImages(); window.print();
}
// The rate lines of a stay: one line per change of the nightly rate.
function pfRates(r) {
  const nl = r.arrive < r.depart ? (r.rateManual && r.rate != null ? quote(r).map(() => r.rate) : quote(r)) : [], out = [];
  nl.forEach((v0, i) => { const d = addDays(r.arrive, i), v = r.rates && r.rates[d] != null ? r.rates[d] : v0, e = addDays(r.arrive, i + 1), L = out[out.length - 1]; if (L && L.v === v) L.to = e; else out.push({ from: d, to: e, v }); });
  return out;
}
function regPrintHtml(r, sig) {
  const c = S.config, rates = pfRates(r), pay = r.payType === 'Card' || r.cardLast4 ? 'Credit card' + (r.cardType ? ' ' + r.cardType : '') + (r.cardLast4 ? ' XXXXXXXXXXXX' + r.cardLast4 : '') : (r.payType || r.guarantee || '');
  const tp = (c.types || []).find(t => t.code === r.type), p2 = (a, b) => `<div>${a}</div><div>${b}</div>`;
  const kv = (k, v) => String(v || '').trim() ? `<tr><td class="k">${k}</td><td>${v}</td></tr>` : '', ai = r.ai || {}, dl = /licen/i.test(ai.idType || ''), hasId = !!(r.guestId || '').trim();
  const notice = String(c.regText || '').split(/\n+/).filter(x => x.trim()).map(x => `<p>${esc(x)}</p>`).join('') || '<p>By signing below, I acknowledge that I have read, understood, and agree to abide by the hotel\u2019s terms and conditions.</p>';
  const expiry = ai.idExpires ? mdy(ai.idExpires) : '';
  const box = inner => `<div class="reg-box">${inner || ''}</div>`;
  const sigImg = sig ? `<img src="${sig}" alt="Guest signature">` : '';
  return `<div class="reg"><div class="reg-top"><div class="reg-l"><p class="reg-n"><b>${esc(gname(r))}</b> <span class="reg-room">Room: ${esc(r.room || '')}</span></p>
    <div class="reg-g">${p2('Arrival: ' + mdy(r.arrive), 'Account: <b>' + esc(r.conf) + '</b>')}${p2('Departure: ' + mdy(r.depart), 'Adults: ' + (r.adults || 1))}${p2('Room Type: ' + esc(tp ? tp.name : r.type), 'Children: ' + (r.children || 0))}</div>
    ${r.suppressRate ? '' : `<p>Your rate(s) are as follows</p><table class="reg-r"><tr><th>From</th><th>To</th><th class="num">Rate</th></tr>${rates.map(x => `<tr><td>${mdy(x.from)}</td><td>${mdy(x.to)}</td><td class="num">${money(x.v)}</td></tr>`).join('')}</table>${rates.length > 1 ? '<p class="tiny">*Additional rate changes apply</p>' : ''}`}
    <p>Rate is based on length of stay. Additional charges may apply for early departure.</p><p>Rate Acceptance: ______________</p>
    <p>GTD/Payment: ${esc(pay)}</p><p>Address: ${pfLines([r.addr1, r.addr2, [r.city, [r.state, r.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')])}</p><p>Company: ${esc(r.company || '')}</p>${r.vehicle ? `<p>Vehicle: ${esc(r.vehicle)}</p>` : ''}
    <p class="reg-id">ID #: ${esc(r.guestId || '')}<br>ID Expiry Date: ${esc(expiry)}<br>ID Country: ${esc(hasId ? r.country || '' : '')}<br>License No.#: ${esc(dl ? r.guestId || '' : '')}<br>State: ${esc(dl ? r.state || '' : '')}</p>
    <p>Remark: ${esc(r.requests || '')}</p></div>
    <div class="reg-r2">${pfLogo()}<table class="fol-kv">${kv('Your Room Number is:', esc(r.room || ''))}${kv('Our telephone number is:', esc(c.phone || c.resPhone || ''))}${c.fax ? kv('Our fax number is:', esc(c.fax)) : ''}${kv('Check Out Time:', esc(t12(c.checkoutTime)))}${kv('Our mailing address is:', pfLines([c.address, cityLineC(c)]))}${kv('Our email address is:', esc(pfEmail()))}</table>
    ${c.resPhone || c.phone ? `<p class="reg-call">For reservations at this hotel please call ${esc(c.resPhone || c.phone)}.</p>` : ''}</div></div>
    <div class="reg-pol">${pfPolicies()}</div><div class="reg-note"><p class="reg-nh"><b>Notice:</b></p>${notice}</div>
    <div class="reg-sigs"><div><div class="reg-sl">Guest Signature</div>${box(sigImg)}<div class="tiny">By Signing above, I agree to these terms and conditions.${sig ? ' (signed online' + (r.pc && r.pc.sigAt ? ' on ' + new Date(r.pc.sigAt).toLocaleDateString('en-US') : '') + ')' : ''}</div></div><div><div class="reg-sl">Desk Clerk Signature</div>${box('')}</div></div>
    <div class="reg-foot"><span>Printed On: ${pfNow()}</span><span>Checked In By : ${esc(r.ciBy || r.createdBy || '')}</span></div></div>`;
}
async function printReg(r, sig) { const br = S.brand || {}; $('#print').innerHTML = regPrintHtml(r, sig) + (typeof wifiPrint === 'function' ? wifiPrint(r) : ''); await pfWaitImages(); window.print(); }

// The confirmation letter (same words as the e-mailed confirmation, see cloud/src/hotel-core.js emailConf).
function confPrintHtml(r) {
  const c = S.config, ti = ((c.typeInfo || {})[r.type] || {}).desc || (c.types.find(t => t.code === r.type) || {}).name || r.type, rates = pfRates(r), A = (c.rules || {}).arrive || {}, rel = t12(A.releaseTime || '18:00');
  const g = String(r.guarantee || 'Credit card').replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase(), cancel = policyLines()[0] || '';
  return `<div class="cnf"><div class="cnf-h"><div class="cnf-hot">${pfLogo()}<div><b class="fol-name">${esc(c.name)}</b><br>${pfLines([c.address, cityLineC(c), c.phone || c.resPhone, pfEmail()])}</div></div><div class="cnf-acct">Account Number: <b>${esc(r.conf)}</b>${r.channel && r.otaRes ? '<br>Booking Site Number: <b>' + esc(r.otaRes) + '</b>' : ''}</div></div>
    <p class="cnf-date">${esc(dlong(B()))}</p><p>Dear ${esc(((r.first || '') + ' ' + (r.last || '')).trim())}:</p>
    <p>We are delighted that you will be staying with us. We have reserved a room with ${esc(ti)} for you.</p>
    <table class="cnf-ad"><tr><td>Arrive: <b>${esc(dlong(r.arrive))}</b></td><td>Depart: <b>${esc(dlong(r.depart))}</b></td></tr></table>
    <p>Check in begins at ${esc(t12(c.checkinTime))} and check out is by ${esc(t12(c.checkoutTime))} on ${esc(dlong(r.depart))}.</p>
    ${r.suppressRate ? '' : `<p>Your rate(s) are as follows based on the night(s) of your stay:</p><table class="cnf-r"><tr><th>From</th><th>Through</th><th>Rate</th></tr>${rates.map(x => `<tr><td>${mdy(x.from)}</td><td>${mdy(addDays(x.to, -1))}</td><td>${money(x.v)}</td></tr>`).join('')}</table>`}
    <p>Rates quoted are per day and exclude applicable taxes.</p><p>If you are exempt from any of these taxes, please contact the hotel directly and present all required documentation at time of check in.</p>
    <p>Your reservation has been placed on a ${esc(g)} hold. If you will be arriving later than ${esc(rel)} local hotel time on the day of arrival please call the hotel to guarantee your reservation.${cancel ? ' ' + esc(cancel) : ''}</p>
    ${c.phone || c.resPhone ? `<p>If you have any questions, please do not hesitate to call our hotel staff at ${esc(c.phone || c.resPhone)}.</p>` : ''}<p class="cnf-sin">Sincerely,<br><br>${esc(c.gm || '')}<br>General Manager</p></div>`;
}
async function printConf(r) { $('#print').innerHTML = confPrintHtml(r); await pfWaitImages(); window.print(); }
