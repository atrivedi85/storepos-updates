// Hotel Desk: card terminal (PAX A35). The "Card terminal" window on the folio (Sale / Refund / Void, "Follow the terminal", Cancel, unknown handling)
// and Setup > Card Terminal (terminals, test connection, close batch, paired helpers, how to set up the A35).
// Loaded after app.js (shares S, FO, ED, op, api, run, esc, money, toCents, toast, $, boss, render, view, openFolio, drawFolio, refresh, appBridge).
// Every button here uses data-ka="..." (not data-act). Server side: cloud/src/hotel-card.js. Who talks to the terminal:
//   inside the Android app: the app itself (HotelAndroid.cardSale(json) ... answers through window.hotelCardResult(json))
//   everywhere else: the Hotel Desk Card Helper program on the front-desk PC (the server relays).
'use strict';
const K = { info: null, win: null, tx: null, timer: 0, setup: null, pairTimer: 0, pairCode: null, msg: '' };
const kApp = () => { try { const b = appBridge(); return b && typeof b.cardSale !== 'undefined' ? b : null; } catch (e) { return null; } };
const kVia = () => (kApp() ? 'app' : 'helper');
const kTxt = { sale: 'Card payment', refund: 'Card refund', void: 'Card void', test: 'Test connection', batch: 'Close batch' };
const kBrandLine = x => [x.brand, x.last4 ? '…' + x.last4 : '', x.auth ? 'auth ' + x.auth : '', x.txn ? 'terminal # ' + x.txn : ''].filter(Boolean).join(' · ');
function kResActs(r) {   // a link in the reservation window next to Guest Folio
  if (!r || !r.id || !['reserved', 'inhouse', 'out'].includes(r.status) || !(S.config && S.config.codes.some(k => k.type === 'CRED'))) return '';
  return `<a href="#" data-ka="resOpen">Take Card Payment</a>`;
}

/* ---------- talking to the Android app ---------- */
const kBridgeFn = { sale: 'cardSale', refund: 'cardRefund', void: 'cardVoid', test: 'cardTest', batch: 'cardBatch', cancel: 'cardCancel', lookup: 'cardLookup' };
function kAppSend(send) {   // the server told us what to run; the app runs it on its own Wi-Fi connection and answers through window.hotelCardResult
  const b = kApp(), fn = kBridgeFn[send.op]; if (!b || !fn || typeof b[fn] === 'undefined') throw new Error('This app cannot talk to the card terminal. Update the Hotel Desk app.');
  b[fn](JSON.stringify(send));
}
window.hotelCardResult = async function (json) {   // called by the app: { ecr, op, result }
  let m; try { m = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { return; }
  if (!m || !m.ecr || m.op === 'cancel') return;
  try { const r = await op('cardResult', { ecr: m.ecr, op: m.op === 'lookup' ? 'lookup' : '', result: m.result }); if (K.tx && K.tx.ecr === m.ecr) { K.tx = r.tx; kDraw(); } if (K.setup && r.tx && ['test', 'batch'].includes(r.tx.kind)) kSetupMsg(r.tx); }
  catch (e) { toast(e.message, true); }
};

/* ---------- the window on the folio ---------- */
// prefill: { amount, fee } from the Post Payment page (what was typed there); without it the balance is filled in and the fee is on, like on Post Payment.
async function kOpen(prefill) {
  if (!FO) return;
  await run(async () => {
    K.info = await api('/card/info'); const list = await api('/card/list?res=' + FO.res.id);
    K.win = { res: FO.res.id, mode: 'sale', payments: list.payments, term: (K.info.terminals[0] || {}).id || '', amount: prefill ? prefill.amount : (FO.balance > 0 ? FO.balance : 0), fee: prefill ? prefill.fee !== false : true, orig: '', key: '' };
    K.tx = null; kDraw();
  });
}
function kClose() {
  clearTimeout(K.timer); const w = $('#kcm'); if (w) w.remove(); const had = K.win; K.win = null; K.tx = null;
  if (had && FO) run(async () => { FO = await api('/folio?id=' + FO.res.id); drawFolio(); await refresh(); });
}
function kEsc() { if (K.tx && K.tx.status === 'waiting') return; kClose(); }   // Escape never closes a window that is waiting for the terminal
function kRoute() {
  if (kApp()) return '<span class="hint">This app talks to the terminal itself (same Wi-Fi).</span>';
  return K.info.helperOnline ? '<span class="hint kok">Card Helper on the front-desk PC: connected.</span>' : '<span class="hint kbad">The Card Helper is not running on the front-desk PC. Start "Hotel Desk Card Helper" there.</span>';
}
// Card fee (Setup: "Card fee on payments"): the same sum as Post Payment (payFeeOf in app.js; the server works it out again itself).
const kFeePct = () => (S.config && S.config.payFeePct) || 0;
const kFeeOf = () => { const W = K.win; return W && W.mode === 'sale' && W.fee && kFeePct() > 0 && W.amount > 0 ? payFeeOf(W.amount) : 0; };
function kFeeText() {
  const W = K.win, on = $('#k_feeOut'), b = $('[data-ka=start]'); if (!W) return; const f = kFeeOf(), tot = W.amount + f;
  if (on) on.innerHTML = W.amount > 0 ? (f ? `${money(W.amount)} + ${money(f)} card fee` : 'No card fee') : '';
  if ($('#k_tot')) $('#k_tot').textContent = money(tot > 0 ? tot : 0);
  if (b && W.mode === 'sale') b.textContent = W.amount > 0 ? 'Charge ' + money(tot) : 'Start card payment';
}
function kDraw() {
  const W = K.win; if (!W) return; let html = ''; const t = K.tx;
  if (!t) {
    const I = K.info, pays = W.payments.filter(p => W.mode === 'void' ? p.canVoid : p.left > 0), terms = I.terminals;
    const canStart = terms.length && (kApp() || I.helperOnline) && (W.mode === 'sale' || pays.length);
    html = `<div class="mtitle thin">Card terminal</div>${terms.length ? '' : '<p class="err">No card terminal is set up yet. A manager adds it in Setup › Card Terminal.</p>'}
      <div class="kseg">${[['sale', 'Sale'], ['refund', 'Refund'], ['void', 'Void']].map(([k, l]) => `<button class="btn sm ${W.mode === k ? 'blue' : ''}" data-ka="mode" data-mode="${k}">${l}</button>`).join('')}</div>
      <div class="grid" style="margin-top:10px">${terms.length > 1 ? `<label class="c6">Terminal<select id="k_term">${terms.map(x => `<option value="${esc(x.id)}" ${x.id === W.term ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}
      ${W.mode === 'sale' ? '' : `<label class="c12">Which card payment<select id="k_orig">${pays.length ? pays.map(p => `<option value="${esc(p.ecr)}" ${p.ecr === W.orig ? 'selected' : ''}>${money(W.mode === 'void' ? p.approved : p.left)} · ${esc(kBrandLine(p))} · ${esc(p.bdate)}</option>`).join('') : '<option value="">(none on this folio' + (W.mode === 'void' ? ' that can be voided today' : '') + ')</option>'}</select></label>`}
      ${W.mode === 'void' ? '' : `<label class="c6">Amount<input id="k_amt" inputmode="decimal" value="${W.amount > 0 ? (W.amount / 100).toFixed(2) : ''}"></label>`}</div>
      ${W.mode === 'sale' && kFeePct() > 0 ? `<div class="kfee"><label><input type="checkbox" id="k_fee" ${W.fee ? 'checked' : ''}> Add ${esc(String(kFeePct()))}% card fee</label><span id="k_feeOut"></span><div class="ktot"><span>The card is charged</span><b id="k_tot"></b></div><p class="hint">Turn the fee off for a debit card.</p></div>` : ''}
      <p class="hint" style="margin:8px 0">${W.mode === 'sale' ? 'Balance on the folio: ' + money(FO.balance) + '.' : W.mode === 'void' ? 'A void takes back the whole payment, with its card fee, and works only on the day it was taken.' : 'A refund goes back to the same card. If a card fee was added, its share comes off the folio too. Only a manager can do it.'}</p>
      <div>${kRoute()}</div><div class="err" id="k_err"></div>
      <div class="mfoot"><button class="btn" data-ka="close">Close</button><button class="btn green" data-ka="start" ${canStart ? '' : 'disabled'}>${{ sale: 'Start card payment', refund: 'Start refund', void: 'Void payment' }[W.mode]}</button></div>`;
  } else if (t.status === 'waiting') {
    html = `<div class="mtitle thin">Follow the terminal</div><div class="kbig">${esc(kTxt[t.kind])} of ${money(t.amount)}</div>${t.kind === 'sale' && t.fee ? `<p class="kfeein">${money(t.amount - t.fee)} + ${money(t.fee)} card fee</p>` : ''}<p class="kwait">Ask the guest to tap, insert or swipe the card and follow the screen on <b>${esc(t.termName || 'the terminal')}</b>.</p><p class="hint" id="k_hint">Waiting for the terminal…</p>
      <div class="mfoot"><button class="btn red" data-ka="cancel">Cancel</button></div>`;
  } else if (t.status === 'approved' || t.status === 'partial') {
    html = `<div class="mtitle thin">${t.status === 'partial' ? 'Partly approved' : 'Approved'}</div><div class="kbig kokc">${money(t.approved)}</div>${t.kind === 'sale' && t.fee ? `<p class="kfeein">${money(t.approved - t.fee)} + ${money(t.fee)} card fee</p>` : ''}<p>${esc(kBrandLine(t))}</p>${/^CHECK THE RECEIPT/.test(t.msg || '') ? `<p class="kwarn"><b>${esc(t.msg)}</b></p>` : ''}
      ${t.status === 'partial' ? `<p class="kwarn"><b>${money(t.due)} is still due${t.fee ? ' (before the card fee)' : ''}.</b> Only ${money(t.approved)} was approved and posted to the folio.</p>` : `<p>${t.kind === 'sale' ? 'The payment was posted to the folio.' : 'Posted to the folio.'}</p>`}
      <div class="mfoot">${t.status === 'partial' && t.kind === 'sale' ? '<button class="btn blue" data-ka="rest">Take the rest</button>' : ''}<button class="btn green" data-ka="close">Done</button></div>`;
  } else if (t.status === 'unknown') {
    html = `<div class="mtitle thin">Not sure what happened</div><p class="kwarn"><b>Check the terminal screen and the batch before trying again.</b></p><p>${esc(t.msg)}</p><p class="hint">Nothing was posted to the folio. If the card was charged, "Look up this payment" asks the terminal and posts it for you.</p>
      <div class="mfoot"><button class="btn" data-ka="close">Close</button><button class="btn red" data-ka="dismiss">Not charged</button><button class="btn blue" data-ka="lookup">Look up this payment</button></div>`;
  } else {
    html = `<div class="mtitle thin">${t.status === 'declined' ? 'Declined' : t.status === 'cancelled' ? 'Cancelled' : 'Not done'}</div><p class="${t.status === 'declined' ? 'err' : ''}">${esc(t.msg || '')}</p><p class="hint">Nothing was posted to the folio.</p>
      <div class="mfoot"><button class="btn" data-ka="close">Close</button><button class="btn blue" data-ka="again">Try again</button></div>`;
  }
  let box = $('#kcm'); if (!box) { $('#modal').insertAdjacentHTML('beforeend', '<div class="mback" id="kcm" style="z-index:60"><div class="mbox sm" id="kbox"></div></div>'); box = $('#kcm'); }
  $('#kbox').innerHTML = html; kFeeText();
}
function kRead() {
  const W = K.win; if (!W) return; if ($('#k_term')) W.term = $('#k_term').value; if ($('#k_orig')) W.orig = $('#k_orig').value;
  if ($('#k_amt')) { const c = toCents($('#k_amt').value); W.amount = c > 0 ? c : 0; } if ($('#k_fee')) W.fee = $('#k_fee').checked;
}
document.addEventListener('input', e => { if (K.win && !K.tx && (e.target.id === 'k_amt' || e.target.id === 'k_fee')) { kRead(); kFeeText(); } });

/* ---------- Post Payment: a button to run the card on the terminal ---------- */
// Only when this hotel has a terminal set up. It takes the Amount and the card fee box from the page, so nothing is typed twice, and the payment posts itself.
async function kPayButton() {
  const bar = $('#txPage .txbar'); if (!bar || bar.querySelector('[data-ka=payRun]')) return;
  let I; try { I = await api('/card/info'); } catch (e) { return; } if (!I.terminals.length || !$('#txPage .txbar') || $('#txPage [data-ka=payRun]')) return;
  $('#txPage .txbar').insertAdjacentHTML('afterend', '<div class="kpayrun" id="k_payRun" hidden><button type="button" class="btn green" data-ka="payRun">Charge the card on the terminal</button><p class="hint">The payment posts by itself when the card is approved. SAVE is only for a card you already ran by hand.</p></div>'); kPayShow();
}
function kPayShow() {
  const box = $('#k_payRun'), pc = $('#p_code'); if (!box || !pc) return; const k = S.config.codes.find(x => x.code === pc.value), sp = $('#p_split');
  box.hidden = !(k && k.type === 'CRED') || !!(sp && sp.checked); const old = box.nextElementSibling; if (old && old.matches('p.hint')) old.hidden = !box.hidden;   // "Run the card on your terminal first" is only for a card run by hand
}
document.addEventListener('change', e => { if (['p_code', 'p_split'].includes(e.target.id)) kPayShow(); });
async function kStart() {
  kRead(); const W = K.win, err = m => { const e = $('#k_err'); if (e) e.textContent = m; };
  if (W.mode !== 'void' && !(W.amount > 0)) return err('Type the amount.');
  if (W.mode !== 'sale' && !W.orig) return err('Pick the card payment.');
  W.key = W.key || (Date.now().toString(36) + Math.random().toString(36).slice(2, 8));   // a double click starts one payment, not two
  try {
    const r = await op('cardStart', { kind: W.mode, term: W.term, res: W.res, amount: W.amount, cardFee: kFeeOf() > 0 || undefined, orig: W.orig, via: kVia(), key: W.key });
    K.tx = r.tx; kDraw(); if (r.send && r.tx.status === 'waiting' && !r.again) kAppSend(r.send); kPoll();
  } catch (e) { if (e.cancelled) return; err(e.message); }
}
function kPoll() {
  clearTimeout(K.timer); if (!K.tx || K.tx.status !== 'waiting' || (!K.win && !K.setup)) return;
  K.timer = setTimeout(async () => {
    try { const r = await api('/card/tx?ecr=' + K.tx.ecr); const was = K.tx.status; K.tx = r.tx; if (K.win && (r.tx.status !== was)) kDraw(); if (K.setup && r.tx.status !== 'waiting') kSetupMsg(r.tx); }
    catch (e) { const h = $('#k_hint'); if (h) h.textContent = 'Lost touch with Hotel Desk. Trying again…'; }
    kPoll();
  }, 1500);
}
async function kCancel() {
  const t = K.tx; if (!t) return; const h = $('#k_hint'); if (h) h.textContent = 'Cancelling…';
  try { const r = await op('cardCancel', { ecr: t.ecr }); if (r.send) kAppSend(r.send); } catch (e) { toast(e.message, true); }
}
async function kLookup() {
  const t = K.tx; if (!t) return; try { const r = await op('cardLookup', { ecr: t.ecr }); if (r.send) kAppSend(r.send); toast('Asking the terminal…'); K.tx = r.tx; setTimeout(async () => { try { K.tx = (await api('/card/tx?ecr=' + t.ecr)).tx; kDraw(); } catch (e) { /* the next poll shows it */ } }, 4000); kPollUnknown(t.ecr); } catch (e) { toast(e.message, true); }
}
function kPollUnknown(ecr, n) {   // after "Look up this payment": the answer arrives in a few seconds
  n = n || 0; if (n > 12) return; setTimeout(async () => { try { const x = (await api('/card/tx?ecr=' + ecr)).tx; if (K.tx && K.tx.ecr === ecr && (x.status !== K.tx.status || x.msg !== K.tx.msg)) { K.tx = x; kDraw(); } } catch (e) { /* retry */ } if (!K.tx || K.tx.status === 'unknown') kPollUnknown(ecr, n + 1); }, 2500);
}

/* ---------- Setup > Card Terminal ---------- */
function kSetupPage() {
  kKeepTyped(); setTimeout(kSetupLoad, 0);
  return `<p class="backl"><a href="#" data-act="setupHome">‹ Setup</a></p><h1>Card Terminal</h1><div id="kSetup"><div class="hint">Loading…</div></div>`;
}
async function kSetupLoad() { await run(async () => { if (!boss()) { $('#kSetup').innerHTML = '<div class="card"><p>Only the owner or a manager can set up the card terminal.</p></div>'; return; } K.setup = await api('/card/setup'); kSetupDraw(); }); }
function kSetupMsg(tx) { K.setup.last = tx; kSetupDraw(); }
// This page is redrawn every 20 seconds (so a helper shows as "Connected" while it is being paired). What is typed in the terminal rows and not
// saved yet has to survive that: when the rows on screen are not what was drawn, they become the unsaved rows (K.terms) before the redraw.
function kKeepTyped() { if (!K.drawn || !document.querySelector('#kSetup tr[data-i]')) return; const rows = kTermRead(); if (JSON.stringify(rows) !== K.drawn) K.terms = rows; }
function kTermRow(t, i) {
  const S2 = K.setup;
  return `<tr data-i="${i}" data-id="${esc(t.id || '')}"><td><input class="kt_name" value="${esc(t.name)}" maxlength="30" placeholder="Front desk"></td><td><input class="kt_ip" value="${esc(t.ip)}" maxlength="15" inputmode="decimal" placeholder="192.168.1.50"></td><td><input class="kt_port" value="${esc(t.port || 10009)}" maxlength="5" inputmode="numeric" style="width:70px"></td><td>TCP</td>
    <td><input class="kt_ver" value="${esc(t.version || '1.28')}" maxlength="6" style="width:60px"></td><td><select class="kt_helper"><option value="">Any PC with the helper</option>${S2.helpers.map(h => `<option value="${esc(h.id)}" ${h.id === t.helper ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select></td>
    <td class="acts">${t.id ? `<button class="btn sm" data-ka="test" data-id="${esc(t.id)}">Test connection</button><button class="btn sm" data-ka="batch" data-id="${esc(t.id)}">Close batch</button>` : '<span class="hint">Save first</span>'}<button class="btn sm red" data-ka="termDel" data-i="${i}">Remove</button></td></tr>`;
}
function kSetupDraw() {
  const S2 = K.setup, box = $('#kSetup'); if (!box) return; const app = !!kApp(), last = S2.last || null;
  const rows = (K.terms || S2.terminals);
  const helpers = S2.helpers.length ? `<table><tr><th>PC</th><th>Status</th><th>Last seen</th><th></th></tr>${S2.helpers.map(h => `<tr><td>${esc(h.name)}</td><td>${h.online ? '<b class="kok">Connected</b>' : 'Not connected'}</td><td>${h.seen ? esc(stamp(h.seen)) : ''}</td><td><button class="btn sm red" data-ka="unpair" data-id="${esc(h.id)}">Unpair</button></td></tr>`).join('')}</table>` : '<p class="hint">No PC is paired yet.</p>';
  const pair = K.pairCode && K.pairCode.expires > Date.now() ? `<div class="card kpair"><p>On the front-desk PC, open the Card Helper and type this code. It works once, for 10 minutes.</p><div class="kcode" id="k_code">${esc(K.pairCode.code)}</div><button class="btn sm" data-ka="copyCode">Copy code</button> <span class="hint" id="k_left"></span></div>` : '';
  box.innerHTML = `<div class="card"><h2>Terminals</h2><p class="hint">Each terminal's name and its address on the hotel network. The A35 listens on port 10009 over TCP.</p>
    <div class="wrap"><table><tr><th>Name</th><th>IP address</th><th>Port</th><th>Link</th><th>Protocol</th><th>Used by</th><th></th></tr>${rows.map(kTermRow).join('') || '<tr><td colspan="7" class="empty">No terminal yet.</td></tr>'}</table></div>
    <div class="acts" style="margin-top:8px"><button class="btn sm" data-ka="termAdd">Add a terminal</button><label style="display:inline-flex;gap:6px;align-items:center;margin-left:10px">Wait for the terminal up to <input id="kt_wait" value="${S2.timeoutSec}" style="width:64px" inputmode="numeric"> seconds</label><button class="btn blue" data-ka="termSave">Save</button></div><div class="err" id="k_err"></div>
    ${last ? `<div class="card ${last.status === 'ok' ? 'ok' : ''}" style="margin-top:10px"><b>${esc(kTxt[last.kind] || '')}${last.termName ? ' · ' + esc(last.termName) : ''}:</b> ${last.status === 'ok' ? 'worked.' : last.status === 'waiting' ? 'follow the terminal…' : '<span class="kbad">' + esc(last.msg) + '</span>'}${last.status === 'ok' && last.msg ? ' ' + esc(last.msg) : ''}</div>` : ''}</div>
    <div class="card"><h2>PCs that talk to the terminal</h2>${app ? '<p class="hint">This Android app talks to the terminal itself, so it needs no helper. The front-desk PC still needs the Card Helper.</p>' : '<p>The terminal is on your own Wi-Fi, so a small program, the <b>Hotel Desk Card Helper</b>, runs on the front-desk PC and talks to it for Hotel Desk.</p>'}
      ${helpers}${pair}<div class="acts" style="margin-top:8px"><button class="btn blue" data-ka="pairNew">Pair a card helper</button><a class="btn" href="/hotel/cardhelper">Download the Card Helper (Windows)</a></div>
      <p class="hint">Download it to the front-desk PC, double-click it, and type the code shown here. Nothing has to be opened on the router. Details: hotel-cardhelper/README.md on GitHub.</p></div>
    <div class="card"><h2>How to set up the PAX A35</h2><ol class="kguide"><li>Connect the terminal to the hotel Wi-Fi or network cable, and find its IP address (type it above).</li><li>On the terminal, tap the four corners of the screen to open the settings menu and type the terminal password (ask Kurv).</li><li>Go to <b>ECR Comm Settings</b> › <b>Ethernet</b> › <b>TCP/IP</b>, set the port to <b>10009</b>, and save.</li><li>Back here press <b>Test connection</b>. It should say the terminal answered with its model and serial number.</li><li>Do a real $1.00 payment on a folio before the first guest, then void it.</li></ol>
    <p class="hint">Give the terminal a fixed ("static") address in the router so it does not change. Ask Kurv to turn <b>tips OFF</b> and any <b>card fee (surcharge) OFF on the terminal</b>: Hotel Desk already adds your card fee, so the guest would pay it twice.</p></div>`;
  K.drawn = JSON.stringify(kTermRead());   // what the rows look like untouched (see kKeepTyped)
}
function kTermRead() {
  return [...document.querySelectorAll('#kSetup tr[data-i]')].map(tr => ({ id: tr.dataset.id || '', name: tr.querySelector('.kt_name').value.trim(), ip: tr.querySelector('.kt_ip').value.trim(), port: tr.querySelector('.kt_port').value.trim(), version: tr.querySelector('.kt_ver').value.trim(), helper: tr.querySelector('.kt_helper').value }));
}
async function kRunSetup(kind, id) {   // Test connection / Close batch
  if (kind === 'batch' && !confirm('Close the batch on this terminal now? Card payments taken so far are sent to the bank, and a void is no longer possible for them.')) return;
  const r = await op('cardStart', { kind, term: id, via: kVia(), key: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }); K.tx = r.tx; K.setup.last = r.tx; kSetupDraw(); if (r.send && r.tx.status === 'waiting') kAppSend(r.send); kPoll();
}
function kPairTick() { clearTimeout(K.pairTimer); const el = $('#k_left'); if (!el || !K.pairCode) return; const s = Math.max(0, Math.round((K.pairCode.expires - Date.now()) / 1000)); if (!s) { K.pairCode = null; return kSetupDraw(); } el.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' left'; K.pairTimer = setTimeout(kPairTick, 1000); }

/* ---------- clicks ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-ka]'); if (!el) return; e.preventDefault(); const a = el.dataset.ka;
  try {
    if (a === 'resOpen') { const id = ED && ED.r && ED.r.id; if (!id) return; await openFolio(id); return kOpen(); }
    if (a === 'open') return kOpen();
    if (a === 'payRun') { const amt = toCents($('#p_amt').value); if (!(amt > 0)) return toast('Type the amount.', true); const fee = !$('#p_fee') || $('#p_fee').checked; drawFolio(); return kOpen({ amount: amt, fee }); }
    if (a === 'close') return kClose();
    if (a === 'mode') { kRead(); K.win.mode = el.dataset.mode; K.win.orig = ''; K.win.key = ''; return kDraw(); }
    if (a === 'start') return kStart();
    if (a === 'cancel') return kCancel();
    if (a === 'lookup') return kLookup();
    if (a === 'dismiss') { if (!confirm('Only press this if the terminal screen and its receipt show the card was NOT charged.')) return; const r = await op('cardDismiss', { ecr: K.tx.ecr }); K.tx = r.tx; return kDraw(); }
    if (a === 'again') { K.tx = null; K.win.key = ''; return kDraw(); }
    if (a === 'rest') { const due = K.tx.due; K.tx = null; K.win.mode = 'sale'; K.win.amount = due; K.win.key = ''; return kDraw(); }
    // Setup page
    if (a === 'termAdd') { K.terms = kTermRead(); K.terms.push({ id: '', name: K.terms.length ? '' : 'Front desk', ip: '', port: 10009, version: '1.28', helper: '' }); return kSetupDraw(); }
    if (a === 'termDel') { K.terms = kTermRead(); K.terms.splice(+el.dataset.i, 1); return kSetupDraw(); }
    if (a === 'termSave') { const r = await op('cardTermSave', { terminals: kTermRead(), timeoutSec: Number($('#kt_wait').value) || 300 }); K.terms = null; K.setup.terminals = r.terminals; K.setup.timeoutSec = r.timeoutSec; kSetupDraw(); toast('Saved.'); return; }
    if (a === 'test' || a === 'batch') { K.terms = null; return kRunSetup(a, el.dataset.id); }
    if (a === 'pairNew') { const r = await op('cardPairNew', {}); K.pairCode = r; kSetupDraw(); kPairTick(); return; }
    if (a === 'copyCode') { try { await navigator.clipboard.writeText(K.pairCode.code); toast('Code copied.'); } catch (x) { toast('Copy it by hand.', true); } return; }
    if (a === 'unpair') { if (!confirm('Remove this PC? Card payments will stop working from it until it is paired again.')) return; await op('cardUnpair', { id: el.dataset.id }); K.setup = await api('/card/setup'); kSetupDraw(); return toast('Removed.'); }
  } catch (x) { if (x.cancelled) return; const er = $('#k_err'); if (er) er.textContent = x.message; toast(x.message, true); }
});
