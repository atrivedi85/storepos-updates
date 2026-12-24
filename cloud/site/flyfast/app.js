/* FlyFast screens (trivedipos.com/flyfast). One page; the part after # says which screen. Server: cloud/src/flyfast.js (/api/ff/*). */
(() => {
'use strict';
const $ = s => document.querySelector(s), main = $('#main');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = n => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const num = n => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const today = () => new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);
const dmy = d => d ? d.slice(8, 10) + '-' + d.slice(5, 7) + '-' + d.slice(0, 4) : '';
const when = t => new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const PAYNAME = { PAID: 'Paid', TOPAY: 'To Pay', TBB: 'TBB', FOC: 'FOC' };
const payTag = p => '<span class="pay ' + esc(p) + '">' + esc(PAYNAME[p] || p) + '</span>';
const stTag = s => '<span class="st ' + esc(s) + '">' + esc(s) + '</span>';
let ME = null, B = null, CO = Number(localStorage.getItem('ff.co') || 0), dashBranch = 0;

function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'on' + (bad ? ' bad' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = ''; }, bad ? 5000 : 2500); }
async function api(method, path, body) {
  const r = await fetch('/api/ff/' + path, { method, credentials: 'same-origin', headers: { 'x-ld': '1', 'x-ff-co': String(CO || ''), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { location.href = '/signin?next=' + encodeURIComponent('/flyfast/' + location.hash); throw new Error('Please sign in.'); }
  let d = {}; try { d = await r.json(); } catch (e) { /* none */ }
  if (!r.ok) throw new Error(d.error || ('Error ' + r.status));
  return d;
}
const get = p => api('GET', p), post = (p, b) => api('POST', p, b);
async function run(btn, fn) { if (btn) btn.disabled = true; try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) btn.disabled = false; } }

/* who am I, which company */
const boss = () => B && (B.role === 'owner' || B.role === 'manager');
const bname = id => (B.branches.find(b => b.id === Number(id)) || {}).name || '';
const activeBranches = () => B.branches.filter(b => b.active);
const branchOpts = (sel, o = {}) => (o.all ? '<option value="0">All branches</option>' : o.blank ? '<option value="">— pick —</option>' : '') +
  activeBranches().filter(b => !o.not || b.id !== Number(o.not)).map(b => '<option value="' + b.id + '"' + (Number(sel) === b.id ? ' selected' : '') + '>' + esc(b.name) + ' (' + esc(b.code) + ')</option>').join('');
const homeBranch = () => { if (B.role === 'clerk') return B.branch; const last = Number(localStorage.getItem('ff.br') || 0), act = activeBranches(); return dashBranch || (act.some(x => x.id === last) ? last : (act.slice().sort((x, y) => x.id - y.id)[0] || {}).id || 0); };   // owner / manager: the branch they last booked at, else the first branch made
function branchPick(id, sel, o) { return boss() ? '<label class="f"><span>Branch</span><select id="' + id + '">' + branchOpts(sel, o) + '</select></label>' : '<label class="f"><span>Branch</span><input value="' + esc(bname(B.branch)) + '" disabled></label>'; }

async function boot() {
  ME = await get('me');
  if (!ME.companies.length) return firstRun();
  if (!ME.companies.some(c => c.co === CO)) CO = ME.companies[0].co;
  localStorage.setItem('ff.co', CO);
  B = await get('boot');
  $('#menu').hidden = false;
  AskKit.mount({ api, title: 'Ask FlyFast', examples: boss() ? ['What is waiting?', "Today's booking and collection", 'Who owes us TBB?', '10 boxes cloth from Raj Traders to Mehta Stores, to pay 500'] : ['What is waiting?', "Today's booking", 'To Pay not collected', 'Trucks on the way'],
    saved: () => route(),
    fill: o => { FILL = o.fill; location.hash = '#/book?pay=' + o.pay + '&t=' + Date.now(); } });
  const coSel = ME.companies.length > 1 ? '<select id="coSel">' + ME.companies.map(c => '<option value="' + c.co + '"' + (c.co === CO ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select>' : '';
  $('#who').innerHTML = 'Welcome <b>' + esc(ME.me.name) + '</b> · ' + esc(B.co.name) + ' · ' + (B.role === 'clerk' ? esc(bname(B.branch)) + ' branch' : esc(B.role)) + coSel + ' · <span id="clock"></span>';
  if ($('#coSel')) $('#coSel').onchange = e => { CO = Number(e.target.value); localStorage.setItem('ff.co', CO); location.hash = '#/'; boot(); };
  const tick = () => { const c = $('#clock'); if (c) c.textContent = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }); };
  tick(); clearInterval(boot.t); boot.t = setInterval(tick, 30e3);
  route();
}
function firstRun() {
  $('#menu').hidden = true; AskKit.unmount(); $('#who').innerHTML = 'Welcome <b>' + esc(ME.me.name) + '</b>';
  if (!ME.canCreate) { main.innerHTML = '<div class="card"><h1>FlyFast</h1><p>You are not in a FlyFast company yet. Ask the owner to add you (Masters → People) with your Trivedi account email.</p></div>'; return; }
  main.innerHTML = '<div class="card" style="max-width:620px"><h1>Set up your transport company</h1><p class="muted">One time only. You can add more branches and people afterwards in Masters.</p>' +
    '<div class="row"><label class="f w"><span>Company name</span><input id="nName" placeholder="Flyfast Transport"></label></div>' +
    '<div class="row"><label class="f"><span>Phone</span><input id="nPhone"></label><label class="f"><span>GST no.</span><input id="nGst"></label></div>' +
    '<div class="row"><label class="f w"><span>Address</span><input id="nAddr"></label></div>' +
    '<h2>Your first branch</h2><div class="row"><label class="f"><span>Branch name</span><input id="nBr" placeholder="Junagadh"></label><label class="f s"><span>Code</span><input id="nCode" placeholder="JND" maxlength="6"></label><label class="f"><span>City</span><input id="nCity"></label></div>' +
    '<div class="actions"><button id="nGo" class="sun">Make my company</button></div></div>';
  $('#nGo').onclick = e => run(e.target, async () => {
    const r = await post('co', { name: $('#nName').value, phone: $('#nPhone').value, gst: $('#nGst').value, address: $('#nAddr').value, branch: $('#nBr').value, code: $('#nCode').value, city: $('#nCity').value });
    CO = r.co; localStorage.setItem('ff.co', CO); toast('Company made'); location.hash = '#/'; boot();
  });
}

/* ---------- router ---------- */
const ROUTES = {};
function route() {
  if (!B) return;
  const h = location.hash.replace(/^#\/?/, ''), [path, qs] = h.split('?'), parts = path.split('/'), q = new URLSearchParams(qs || '');
  document.querySelectorAll('.menu a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#/' + parts[0] || (a.getAttribute('href') === '#/' && !parts[0])));
  const fn = ROUTES[parts[0] || 'home'] || ROUTES.home;
  main.innerHTML = '<p class="muted pad">Loading…</p>'; window.scrollTo(0, 0);
  Promise.resolve(fn(parts.slice(1), q)).catch(e => { main.innerHTML = '<div class="card err">' + esc(e.message) + '</div>'; });
}
window.addEventListener('hashchange', route);
document.addEventListener('keydown', e => {
  const k = { F7: 'PAID', F8: 'TOPAY', F9: 'TBB', F10: 'FOC' }[e.key];
  if (k && B) { e.preventDefault(); location.hash = '#/book?pay=' + k + '&t=' + Date.now(); }
  if (e.key === 'F2' && B) { e.preventDefault(); $('#findNo').focus(); $('#findNo').select(); }
  if (e.altKey && (e.key === 's' || e.key === 'S') && $('#bSave')) { e.preventDefault(); $('#bSave').click(); }
});
$('#find').onsubmit = e => { e.preventDefault(); const v = $('#findNo').value.trim(); if (v) location.hash = '#/lr/' + encodeURIComponent(v.toUpperCase()); };

/* ---------- dashboard ---------- */
ROUTES.home = async () => {
  const d = await get('dash' + (boss() ? '?branch=' + dashBranch : ''));
  const t = (c, title, big, sub, href) => '<a class="tile" style="--c:' + c + '" href="' + href + '"><h3>' + title + '</h3><div class="big">' + big + '</div><div class="sub">' + sub + '</div></a>';
  const bk = d.booking;
  main.innerHTML = '<div class="row" style="justify-content:space-between;margin-bottom:12px"><h1 style="margin:0">Dashboard <span class="muted" style="font-size:14px">' + dmy(d.today) + '</span></h1>' +
    (boss() ? '<label class="f" style="flex:0 1 260px"><span>Branch</span><select id="dB">' + branchOpts(dashBranch, { all: true }) + '</select></label>' : '') + '</div>' +
    '<div class="tiles">' +
    t('#f77f00', "Today's booking", rs(d.bookingTotal), 'Paid ' + rs(bk.PAID.t) + ' · To Pay ' + rs(bk.TOPAY.t) + ' · TBB ' + rs(bk.TBB.t) + '<br>' + (bk.PAID.n + bk.TOPAY.n + bk.TBB.n + bk.FOC.n) + ' LRs', '#/reports?kind=booking') +
    t('#1a7f4b', "Today's delivered cash", rs(d.deliveredCash), 'To Pay money collected at delivery', '#/reports?kind=delivery') +
    t('#2563eb', 'TBB outstanding', rs(d.tbbUnbilled + d.tbbBilledDue), 'Not billed ' + rs(d.tbbUnbilled) + ' · Billed, due ' + rs(d.tbbBilledDue), '#/bills') +
    t('#b45309', 'Pending dispatch', d.pendingDispatch + ' LRs', 'Booked, not loaded on a truck yet', '#/dispatch') +
    t('#7c3aed', 'Trucks coming', d.incoming + ' LRs', 'On the way to ' + (boss() && !dashBranch ? 'all branches' : 'this branch'), '#/incoming') +
    t('#c0392b', 'Pending delivery', d.pendingDelivery + ' LRs', 'Arrived, waiting for the customer', '#/delivery') +
    '</div><div class="card" style="margin-top:16px"><b>Today\'s cash:</b> in ' + rs(d.income) + ' · out ' + rs(d.expense) + ' · <b>net ' + rs(d.income - d.expense) + '</b> <a href="#/cash" style="margin-left:10px">Open cash book</a></div>';
  if ($('#dB')) $('#dB').onchange = e => { dashBranch = Number(e.target.value); route(); };
};

/* ---------- booking (new LR, or change one that is not loaded yet) ---------- */
let PLIST = new Map(), FILL = null;   // FILL: what "✨ Ask" read from a sentence, for the booking form
function applyFill(f, calc) {
  const set = (sel, v, ev = 'change') => { const x = $(sel); if (x && v !== undefined) { x.value = v; x.dispatchEvent(new Event(ev, { bubbles: true })); } };
  set('#bFrm', f.frm); set('#bDest', f.dest);
  for (const [k, id] of [['cnor', 'cn'], ['cnee', 'ce']]) { const p = f[k]; if (!p) continue; $('#' + id + 'N').dataset.id = p.id || ''; $('#' + id + 'P').value = p.phone || ''; $('#' + id + 'G').value = p.gst || ''; set('#' + id + 'N', p.name, 'input'); }
  const row = $('#items').rows[0];
  if (f.qty) row.querySelector('.iq').value = f.qty; row.querySelector('.ip').value = f.packing || 'Box'; row.querySelector('.is').value = f.said || '';
  if (f.freight) document.querySelector('.chg[data-k=freight]').value = f.freight;
  calc();
  $('#payTabs').insertAdjacentHTML('beforebegin', '<div class="card filled" role="status">Filled from what you asked. Check every box, then press <b>Save</b>. Nothing is booked yet.' + (f.notes || []).map(n => '<div class="todo">• ' + esc(n) + '</div>').join('') + '</div>');
}
function partyList() { PLIST = new Map(); return '<datalist id="plist">' + B.parties.filter(p => p.active).map(p => { const label = p.name + (p.phone ? ' · ' + p.phone : '') + (p.city ? ' · ' + p.city : ''); PLIST.set(label, p); return '<option value="' + esc(label) + '">'; }).join('') + '</datalist>'; }
function partyBox(id, title, v) {
  return '<div class="card" style="margin:0"><h2 style="margin-top:0">' + title + '</h2><div class="row"><label class="f w"><span>Name</span><input id="' + id + 'N" list="plist" autocomplete="off" value="' + esc(v.name || '') + '" data-id="' + (v.id || '') + '"></label></div>' +
    '<div class="row"><label class="f"><span>Phone</span><input id="' + id + 'P" value="' + esc(v.phone || '') + '" inputmode="tel"></label><label class="f"><span>GST no.</span><input id="' + id + 'G" value="' + esc(v.gst || '') + '"></label></div><div class="muted" id="' + id + 'T" style="font-size:12px;margin-top:4px"></div></div>';
}
function wireParty(id) {
  const n = $('#' + id + 'N');
  const upd = () => { const p = PLIST.get(n.value); if (p) { n.value = p.name; n.dataset.id = p.id; $('#' + id + 'P').value = p.phone || ''; $('#' + id + 'G').value = p.gst || ''; } else if (!B.parties.some(x => x.id === Number(n.dataset.id) && x.name === n.value)) n.dataset.id = '';
    const pp = B.parties.find(x => x.id === Number(n.dataset.id)); $('#' + id + 'T').textContent = pp ? (pp.tbb ? 'TBB party (monthly bill)' : 'Party from the list') + (pp.city ? ' · ' + pp.city : '') : n.value ? 'New party: it will be saved for next time' : ''; };
  n.addEventListener('input', upd); n.addEventListener('change', upd); upd();
}
const partyVal = id => { const n = $('#' + id + 'N'); return n.dataset.id ? { id: Number(n.dataset.id) } : { name: n.value, phone: $('#' + id + 'P').value, gst: $('#' + id + 'G').value }; };
const itemRow = (it = {}) => '<tr><td style="width:90px"><input class="iq" type="number" min="1" value="' + esc(it.qty || '') + '"></td><td style="width:140px"><select class="ip">' + ME.packing.map(p => '<option' + (p === (it.packing || 'Box') ? ' selected' : '') + '>' + p + '</option>').join('') + '</select></td><td><input class="is" placeholder="Said to contain" value="' + esc(it.said || '') + '"></td><td style="width:40px"><button class="ghost ix" type="button" title="Remove line">✕</button></td></tr>';

ROUTES.book = async (_, q) => {
  let lr = null; if (q.get('edit')) lr = (await get('lr/get?id=' + Number(q.get('edit')))).lr;
  let pay = lr ? lr.pay : (ME.pay.includes(q.get('pay')) ? q.get('pay') : 'TOPAY');
  const frm = lr ? lr.frm : homeBranch(), ch = (lr && lr.charges) || {};
  main.innerHTML = partyList() + '<h1>' + (lr ? 'Change LR ' + esc(lr.no) : 'New booking (LR)') + '</h1>' +
    '<div class="paytabs" id="payTabs">' + ME.pay.map((p, i) => '<button type="button" class="' + p + '" data-p="' + p + '">F' + (7 + i) + ' · ' + PAYNAME[p] + '</button>').join('') + '</div>' +
    '<div class="card"><div class="row">' + (boss() && !lr ? '<label class="f"><span>Booking branch</span><select id="bFrm">' + branchOpts(frm) + '</select></label>' : '<label class="f"><span>Booking branch</span><input value="' + esc(bname(frm)) + '" disabled></label>') +
    '<label class="f"><span>Destination branch</span><select id="bDest">' + branchOpts(lr ? lr.dest : '', { blank: true, not: frm }) + '</select></label>' +
    '<label class="f s"><span>Date</span><input value="' + dmy(lr ? lr.day : today()) + '" disabled></label><div class="f s" style="text-align:right"><span>' + (lr ? 'LR No' : 'Next LR No') + '</span><b id="nextNo" style="font-size:20px;color:var(--ink)">' + esc(lr ? lr.no : (B.nextLr || {})[frm] || '') + '</b></div></div></div>' +
    '<div class="grid2">' + partyBox('cn', 'Consignor (sender)', lr ? { id: lr.cnor, name: lr.cnorName, phone: lr.cnorPhone, gst: lr.cnorGst } : {}) + partyBox('ce', 'Consignee (receiver)', lr ? { id: lr.cnee, name: lr.cneeName, phone: lr.cneePhone, gst: lr.cneeGst } : {}) + '</div>' +
    '<div class="card" style="margin-top:14px"><h2 style="margin-top:0">Goods</h2><table class="items"><thead><tr><th>Packages</th><th>Packing</th><th>Said to contain</th><th></th></tr></thead><tbody id="items">' + ((lr && lr.items) || [{}]).map(itemRow).join('') + '</tbody></table>' +
    '<button type="button" class="ghost" id="addItem" style="margin-top:6px">+ Add line</button>' +
    '<div class="row" style="margin-top:10px"><label class="f s"><span>Actual weight (kg)</span><input id="bW" type="number" min="0" value="' + esc(lr ? lr.weight : '') + '"></label><label class="f s"><span>Charged weight</span><input id="bCW" type="number" min="0" value="' + esc(lr ? lr.chWeight : '') + '"></label>' +
    '<label class="f s"><span>Rate per kg ₹</span><input id="bWR" type="number" min="0" step="any" value="' + esc(lr ? lr.wtRate || '' : '') + '"></label>' +
    '<label class="f s"><span>Goods value ₹</span><input id="bV" type="number" min="0" value="' + esc(lr ? lr.value : '') + '"></label><label class="f"><span>Invoice no.</span><input id="bInv" value="' + esc(lr ? lr.invNo : '') + '"></label>' +
    '<label class="f"><span>E-way bill</span><input id="bEwb" value="' + esc(lr ? lr.ewb : '') + '"></label><label class="f"><span>Private mark</span><input id="bPm" value="' + esc(lr ? lr.privateMark : '') + '"></label></div></div>' +
    '<div class="card"><h2 style="margin-top:0">Charges</h2><div class="row">' + ME.charges.map(([k, n]) => '<label class="f s"><span>' + n + '</span><input class="chg" data-k="' + k + '" type="number" min="0" step="any" value="' + esc(ch[k] || '') + '"></label>').join('') +
    '<label class="f s"><span>GST</span><select id="bGst">' + [0, 5, 12, 18].map(g => '<option value="' + g + '"' + (lr && lr.gstPct === g ? ' selected' : '') + '>' + (g ? g + '%' : 'None') + '</option>').join('') + '</select></label></div>' +
    '<div class="row" style="margin-top:10px"><label class="f w"><span>Remarks</span><input id="bRem" value="' + esc(lr ? lr.remarks : '') + '"></label><label class="f s" id="modeBox"><span>Paid by</span><select id="bMode"><option>Cash</option><option>UPI</option></select></label><div style="flex:1 1 200px"><div class="muted" style="text-align:right;font-size:12px" id="bSub"></div><div class="total" id="bTot">₹0</div></div></div>' +
    '<div class="actions"><button class="sun" id="bSave">' + (lr ? 'Save changes' : 'Save & print LR') + '</button>' + (lr ? '' : '<button class="ghost" id="bSaveNew">Save, next booking</button>') + '<a href="#/" style="align-self:center;margin-left:8px">Back</a></div><div id="bErr" class="err" style="margin-top:8px"></div></div>';
  const setPay = p => { pay = p; document.querySelectorAll('#payTabs button').forEach(b => b.classList.toggle('on', b.dataset.p === p)); $('#modeBox').style.visibility = p === 'PAID' ? 'visible' : 'hidden'; calc(); };
  const calc = () => { let s = 0; document.querySelectorAll('.chg').forEach(i => { s += Number(i.value) || 0; }); const g = Math.round(s * Number($('#bGst').value)) / 100; $('#bSub').textContent = g ? 'Charges ' + rs(s) + ' + GST ' + rs(g) : ''; $('#bTot').textContent = pay === 'FOC' ? 'FOC · ₹0' : PAYNAME[pay] + ' · ' + rs(s + g); };
  document.querySelectorAll('#payTabs button').forEach(b => { b.onclick = () => setPay(b.dataset.p); });
  if (lr) document.querySelectorAll('#payTabs button').forEach(b => { b.disabled = false; });
  main.addEventListener('input', e => { if (e.target.classList.contains('chg')) calc(); });
  $('#bGst').onchange = calc;
  if ($('#bFrm')) $('#bFrm').onchange = e => { const d = $('#bDest').value; $('#bDest').innerHTML = branchOpts(d, { blank: true, not: e.target.value }); $('#nextNo').textContent = (B.nextLr || {})[e.target.value] || ''; try { localStorage.setItem('ff.br', e.target.value); } catch (x) { /* private mode */ } };
  const wtFreight = () => { const r = Number($('#bWR').value), w = Number($('#bCW').value) || Number($('#bW').value); if (r > 0 && w > 0) { document.querySelector('.chg[data-k=freight]').value = Math.round(r * w * 100) / 100; calc(); } };
  $('#bWR').oninput = wtFreight; $('#bW').addEventListener('input', wtFreight); $('#bCW').addEventListener('input', wtFreight);
  $('#addItem').onclick = () => $('#items').insertAdjacentHTML('beforeend', itemRow());
  $('#items').onclick = e => { if (e.target.classList.contains('ix') && $('#items').rows.length > 1) e.target.closest('tr').remove(); };
  wireParty('cn'); wireParty('ce'); setPay(pay);
  if (!lr) setTimeout(() => $('#bDest').focus(), 50);
  if (!lr && FILL) { applyFill(FILL, calc); FILL = null; }
  const body = () => ({ pay, frm: $('#bFrm') ? Number($('#bFrm').value) : frm, dest: Number($('#bDest').value), cnor: partyVal('cn'), cnee: partyVal('ce'),
    items: [...$('#items').rows].map(r => ({ qty: r.querySelector('.iq').value, packing: r.querySelector('.ip').value, said: r.querySelector('.is').value })),
    weight: $('#bW').value, chWeight: $('#bCW').value, wtRate: $('#bWR').value, value: $('#bV').value, invNo: $('#bInv').value, ewb: $('#bEwb').value, privateMark: $('#bPm').value,
    charges: Object.fromEntries([...document.querySelectorAll('.chg')].map(i => [i.dataset.k, i.value])), gstPct: Number($('#bGst').value), remarks: $('#bRem').value, mode: $('#bMode').value });
  const save = (btn, next) => run(btn, async () => {
    $('#bErr').textContent = '';
    try {
      const r = lr ? await post('lr/edit', { ...body(), id: lr.id }) : await post('lr', body());
      B = await get('boot');   // new parties typed at the counter
      toast((lr ? 'Saved LR ' : 'Booked LR ') + r.no);
      if (next) { location.hash = '#/book?pay=' + pay + '&t=' + Date.now(); return; }
      location.hash = '#/lr/' + encodeURIComponent(r.no) + (lr ? '' : '?print=1');
    } catch (e) { $('#bErr').textContent = e.message; throw e; }
  });
  $('#bSave').onclick = e => save(e.target, false);
  if ($('#bSaveNew')) $('#bSaveNew').onclick = e => save(e.target, true);
};

/* ---------- one LR ---------- */
function lrDoc(lr, copy) {
  const c = B.co, ch = lr.charges || {}, rows = ME.charges.filter(([k]) => ch[k]).map(([k, n]) => '<tr><td>' + n + '</td><td class="n">' + num(ch[k]) + '</td></tr>').join('');
  return '<div class="doc"><div class="hd"><div><h2>' + esc(c.name) + '</h2><div>' + esc(c.address || '') + (c.phone ? ' · Ph ' + esc(c.phone) : '') + (c.gst ? ' · GST ' + esc(c.gst) : '') + '</div></div>' +
    '<div style="text-align:right"><div class="copy">' + esc(copy) + '</div><div style="font-size:16px"><b>LR No. ' + esc(lr.no) + '</b></div><div>Date ' + dmy(lr.day) + '</div></div></div>' +
    '<div style="display:flex;justify-content:space-between;align-items:center"><div style="font-size:15px"><b>' + esc(lr.frmName) + '</b> → <b>' + esc(lr.destName) + '</b></div><span class="stamp">' + esc(PAYNAME[lr.pay]) + '</span></div>' +
    '<div class="cols"><div class="box"><b>Consignor:</b> ' + esc(lr.cnorName) + '<br>' + esc(lr.cnorPhone || '') + (lr.cnorGst ? ' · GST ' + esc(lr.cnorGst) : '') + '</div><div class="box"><b>Consignee:</b> ' + esc(lr.cneeName) + '<br>' + esc(lr.cneePhone || '') + (lr.cneeGst ? ' · GST ' + esc(lr.cneeGst) : '') + '</div></div>' +
    '<div class="cols" style="grid-template-columns:2fr 1fr"><table><thead><tr><th>Pkgs</th><th>Packing</th><th>Said to contain</th></tr></thead><tbody>' + (lr.items || []).map(it => '<tr><td>' + it.qty + '</td><td>' + esc(it.packing) + '</td><td>' + esc(it.said) + '</td></tr>').join('') +
    '<tr><td><b>' + lr.pkgs + '</b></td><td colspan="2">Weight ' + num(lr.weight) + ' kg · Charged ' + num(lr.chWeight) + ' kg · Value ' + rs(lr.value) + (lr.invNo ? ' · Inv ' + esc(lr.invNo) : '') + (lr.ewb ? ' · EWB ' + esc(lr.ewb) : '') + (lr.privateMark ? ' · Mark ' + esc(lr.privateMark) : '') + '</td></tr></tbody></table>' +
    '<table><tbody>' + rows + (lr.gst ? '<tr><td>GST ' + lr.gstPct + '%</td><td class="n">' + num(lr.gst) + '</td></tr>' : '') + '<tr><td><b>Total</b></td><td class="n"><b>' + (lr.pay === 'FOC' ? 'FOC' : rs(lr.total)) + '</b></td></tr></tbody></table></div>' +
    (lr.remarks ? '<div>Remarks: ' + esc(lr.remarks) + '</div>' : '') + (c.terms ? '<div style="font-size:10px;margin-top:4px">' + esc(c.terms) + '</div>' : '<div style="font-size:10px;margin-top:4px">Goods are carried at owner\'s risk. Company is not responsible for leakage, breakage or damage due to bad packing. Subject to local jurisdiction.</div>') +
    '<div class="sign"><span>Consignor signature</span><span>Booked by: ' + esc(lr.by || '') + '</span><span>For ' + esc(c.name) + '</span></div></div>';
}
function printNow(html) { $('#print').innerHTML = html; setTimeout(() => window.print(), 80); }
ROUTES.lr = async (parts, q) => {
  const no = decodeURIComponent(parts[0] || ''), lr = (await get('lr/get?no=' + encodeURIComponent(no))).lr;
  const mine = b => boss() || B.branch === b;
  const ch = lr.charges || {};
  main.innerHTML = '<div class="row" style="justify-content:space-between"><h1>LR ' + esc(lr.no) + ' ' + payTag(lr.pay) + ' ' + stTag(lr.status) + (lr.short ? ' <span class="err">SHORT</span>' : '') + '</h1><div class="actions" style="margin:0">' +
    '<button class="sun" id="pr">Print LR</button>' + (lr.status === 'booked' && mine(lr.frm) ? '<a href="#/book?edit=' + lr.id + '"><button class="ghost">Change</button></a><button class="bad" id="cx">Cancel LR</button>' : '') +
    (lr.status === 'received' && mine(lr.dest) ? '<button id="dl">Deliver</button>' : '') + (lr.status === 'dispatched' && lr.short && mine(lr.dest) ? '<button id="fd">It arrived</button>' : '') + '</div></div>' +
    '<div class="grid2"><div class="card"><table><tbody>' +
    [['Date', dmy(lr.day)], ['From → To', esc(lr.frmName) + ' → ' + esc(lr.destName)], ['Consignor', esc(lr.cnorName) + ' ' + esc(lr.cnorPhone || '')], ['Consignee', esc(lr.cneeName) + ' ' + esc(lr.cneePhone || '')],
      ['Goods', (lr.items || []).map(it => it.qty + ' ' + esc(it.packing) + ' ' + esc(it.said)).join(', ')], ['Weight', num(lr.weight) + ' kg (charged ' + num(lr.chWeight) + ')'], ['Goods value', rs(lr.value) + (lr.invNo ? ' · Inv ' + esc(lr.invNo) : '')],
      ['Charges', ME.charges.filter(([k]) => ch[k]).map(([k, n]) => n + ' ' + num(ch[k])).join(' · ') + (lr.gst ? ' · GST ' + num(lr.gst) : '')], ['Total', '<b>' + rs(lr.total) + '</b>'],
      ['Truck', lr.lsNo ? '<a href="#/ls/' + lr.ls + '">' + esc(lr.lsNo) + '</a> ' + esc(lr.vehicle || '') : '—'], ['Bill', lr.invNo && lr.inv ? '<a href="#/inv/' + lr.inv + '">' + esc(lr.invNo) + '</a>' : '—'],
      ['Delivery', lr.delivery ? 'To ' + esc(lr.delivery.receiver) + ' on ' + when(lr.delivery.at) + (lr.delivery.collected ? ' · collected ' + rs(lr.delivery.collected) + ' (' + esc(lr.delivery.mode) + ')' : '') : '—'], ['Remarks', esc(lr.remarks || lr.cancelReason || '')]]
      .map(([a, b]) => '<tr><th style="width:130px">' + a + '</th><td>' + b + '</td></tr>').join('') + '</tbody></table></div>' +
    '<div class="card"><h2 style="margin-top:0">History</h2><ul class="hist">' + (lr.hist || []).map(x => '<li>' + when(x.at) + ' — ' + esc(x.what) + ' <span class="muted">(' + esc(x.by) + ')</span></li>').join('') + '</ul></div></div>';
  const docs = () => lrDoc(lr, 'Consignor copy') + lrDoc(lr, 'Office copy');
  $('#pr').onclick = () => printNow(docs());
  if (q.get('print')) printNow(docs());
  if ($('#cx')) $('#cx').onclick = e => { const why = prompt('Why is LR ' + lr.no + ' cancelled?'); if (why) run(e.target, async () => { await post('lr/cancel', { id: lr.id, reason: why }); toast('Cancelled'); route(); }); };
  if ($('#dl')) $('#dl').onclick = () => deliverDialog(lr);
  if ($('#fd')) $('#fd').onclick = e => run(e.target, async () => { await post('lr/found', { id: lr.id }); toast('Received'); route(); });
};

/* ---------- loading sheet (dispatch) ---------- */
ROUTES.dispatch = async (_, q) => {
  const frm = boss() ? Number(q.get('frm') || homeBranch()) : B.branch, dest = Number(q.get('dest') || 0);
  const lrs = (await get('lrs?status=booked&frm=' + frm)).lrs;
  const dests = {}; for (const r of lrs) dests[r.dest] = (dests[r.dest] || 0) + 1;
  const list = dest ? lrs.filter(r => r.dest === dest) : [];
  main.innerHTML = '<h1>Loading sheet: put LRs on a truck</h1><div class="card"><div class="row">' + (boss() ? '<label class="f"><span>Loading at</span><select id="dF">' + branchOpts(frm) + '</select></label>' : '') +
    '<label class="f"><span>Truck going to</span><select id="dD"><option value="">— pick —</option>' + activeBranches().filter(b => b.id !== frm).map(b => '<option value="' + b.id + '"' + (b.id === dest ? ' selected' : '') + '>' + esc(b.name) + (dests[b.id] ? ' (' + dests[b.id] + ' waiting)' : '') + '</option>').join('') + '</select></label></div></div>' +
    (!dest ? '<p class="muted">' + lrs.length + ' LRs are waiting at ' + esc(bname(frm)) + '. Pick where the truck is going.</p>' :
      '<div class="card"><div class="tbl"><table><thead><tr><th><input type="checkbox" id="all" checked></th><th>LR</th><th>Date</th><th>Consignor</th><th>Consignee</th><th class="n">Pkgs</th><th>Type</th><th class="n">Amount</th></tr></thead><tbody>' +
      (list.map(r => '<tr><td><input type="checkbox" class="pick" value="' + r.id + '" checked></td><td><a href="#/lr/' + esc(r.no) + '">' + esc(r.no) + '</a></td><td>' + dmy(r.day) + '</td><td>' + esc(r.cnorName) + '</td><td>' + esc(r.cneeName) + '</td><td class="n">' + r.pkgs + '</td><td>' + payTag(r.pay) + '</td><td class="n">' + num(r.total) + '</td></tr>').join('') || '<tr><td colspan="8" class="muted">Nothing waiting for this branch.</td></tr>') +
      '</tbody></table></div><p id="pickSum" class="muted"></p>' +
      '<h2>Truck and hire (LHPV)</h2><div class="row"><label class="f"><span>Truck number</span><input id="tV" placeholder="GJ11AB1234"></label><label class="f"><span>Driver</span><input id="tD"></label><label class="f"><span>Driver phone</span><input id="tP" inputmode="tel"></label><label class="f"><span>Truck owner</span><input id="tO"></label></div>' +
      '<div class="row"><label class="f s"><span>Hire ₹</span><input id="tH" type="number" min="0"></label><label class="f s"><span>Advance now ₹</span><input id="tA" type="number" min="0"></label><label class="f s"><span>Balance at arrival</span><input id="tB" disabled></label><label class="f w"><span>Remarks</span><input id="tR"></label></div>' +
      '<div class="actions"><button class="sun" id="mk"' + (list.length ? '' : ' disabled') + '>Make loading sheet</button></div></div>');
  if ($('#dF')) $('#dF').onchange = e => { location.hash = '#/dispatch?frm=' + e.target.value; };
  $('#dD').onchange = e => { location.hash = '#/dispatch?frm=' + frm + '&dest=' + e.target.value; };
  if (!dest) return;
  const sum = () => { const ids = [...document.querySelectorAll('.pick:checked')].map(i => Number(i.value)), sel = list.filter(r => ids.includes(r.id)); $('#pickSum').textContent = sel.length + ' LRs · ' + sel.reduce((a, r) => a + r.pkgs, 0) + ' packages · To Pay on board ' + rs(sel.filter(r => r.pay === 'TOPAY').reduce((a, r) => a + r.total, 0)); return ids; };
  $('#all').onchange = e => { document.querySelectorAll('.pick').forEach(i => { i.checked = e.target.checked; }); sum(); };
  main.addEventListener('change', e => { if (e.target.classList.contains('pick')) sum(); }); sum();
  const bal = () => { $('#tB').value = rs((Number($('#tH').value) || 0) - (Number($('#tA').value) || 0)); }; $('#tH').oninput = bal; $('#tA').oninput = bal;
  $('#mk').onclick = e => run(e.target, async () => {
    const r = await post('ls', { frm, dest, lrs: sum(), vehicle: $('#tV').value, driver: $('#tD').value, driverPhone: $('#tP').value, truckOwner: $('#tO').value, hire: $('#tH').value, advance: $('#tA').value, remarks: $('#tR').value });
    toast('Loading sheet ' + r.no + ' made'); location.hash = '#/ls/' + r.id + '?print=1';
  });
};
function lsDoc(s, lrs) {
  const c = B.co;
  return '<div class="doc"><div class="hd"><div><h2>' + esc(c.name) + '</h2><div>Loading sheet + truck hire (LHPV)</div></div><div style="text-align:right"><b style="font-size:16px">' + esc(s.no) + '</b><br>Date ' + dmy(s.day) + '</div></div>' +
    '<div class="cols"><div class="box"><b>' + esc(s.frmName) + ' → ' + esc(s.destName) + '</b><br>Truck <b>' + esc(s.vehicle) + '</b> · Driver ' + esc(s.driver || '') + ' ' + esc(s.driverPhone || '') + (s.owner ? '<br>Owner ' + esc(s.owner) : '') + '</div>' +
    '<div class="box">Hire ' + rs(s.hire) + ' · Advance ' + rs(s.advance) + '<br><b>Balance at arrival ' + rs(s.balance) + '</b>' + (s.receivedAt ? '<br>Balance paid ' + rs(s.balancePaid) : '') + '</div></div>' +
    '<table><thead><tr><th>#</th><th>LR</th><th>Consignor</th><th>Consignee</th><th>Pkgs</th><th>Type</th><th>Amount</th></tr></thead><tbody>' +
    lrs.map((r, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(r.no) + '</td><td>' + esc(r.cnorName) + '</td><td>' + esc(r.cneeName) + '</td><td>' + r.pkgs + '</td><td>' + PAYNAME[r.pay] + '</td><td style="text-align:right">' + num(r.total) + '</td></tr>').join('') +
    '<tr><td colspan="4"><b>' + lrs.length + ' LRs</b></td><td><b>' + lrs.reduce((a, r) => a + r.pkgs, 0) + '</b></td><td>To Pay</td><td style="text-align:right"><b>' + num(lrs.filter(r => r.pay === 'TOPAY').reduce((a, r) => a + r.total, 0)) + '</b></td></tr></tbody></table>' +
    '<div class="sign"><span>Driver signature</span><span>Loaded by: ' + esc(s.by || '') + '</span><span>Received by</span></div></div>';
}
ROUTES.ls = async (parts, q) => {
  const d = await get('ls/get?id=' + Number(parts[0])), s = d.ls;
  main.innerHTML = '<div class="row" style="justify-content:space-between"><h1>' + esc(s.no) + ' ' + stTag(s.status === 'short' ? 'dispatched' : s.status) + (s.status === 'short' ? ' <span class="err">' + s.short + ' SHORT</span>' : '') + '</h1><div class="actions" style="margin:0"><button class="sun" id="pr">Print</button>' +
    (s.status === 'dispatched' && (boss() || B.branch === s.dest) ? '<a href="#/recv/' + s.id + '"><button>Receive this truck</button></a>' : '') + '</div></div>' +
    '<div class="card">' + esc(s.frmName) + ' → ' + esc(s.destName) + ' · Truck <b>' + esc(s.vehicle) + '</b> · Driver ' + esc(s.driver || '') + ' ' + esc(s.driverPhone || '') + ' · Hire ' + rs(s.hire) + ' · Advance ' + rs(s.advance) + ' · Balance ' + rs(s.balance) +
    (s.receivedAt ? ' · Received ' + when(s.receivedAt) + ', balance paid ' + rs(s.balancePaid) : '') + '</div>' + lrTable(d.lrs);
  $('#pr').onclick = () => printNow(lsDoc(s, d.lrs)); if (q.get('print')) printNow(lsDoc(s, d.lrs));
};
function lrTable(lrs, o = {}) {
  return '<div class="tbl"><table><thead><tr><th>LR</th><th>Date</th><th>From</th><th>To</th><th>Consignor</th><th>Consignee</th><th class="n">Pkgs</th><th>Type</th><th class="n">Amount</th><th>Status</th>' + (o.extra ? '<th></th>' : '') + '</tr></thead><tbody>' +
    (lrs.map(r => '<tr class="click" data-no="' + esc(r.no) + '"><td><b>' + esc(r.no) + '</b></td><td>' + dmy(r.day) + '</td><td>' + esc(r.frmName) + '</td><td>' + esc(r.destName) + '</td><td>' + esc(r.cnorName) + '</td><td>' + esc(r.cneeName) + '</td><td class="n">' + r.pkgs + '</td><td>' + payTag(r.pay) + '</td><td class="n">' + num(r.total) + '</td><td>' + stTag(r.status) + (r.short ? ' <span class="err">short</span>' : '') + '</td>' + (o.extra ? '<td>' + o.extra(r) + '</td>' : '') + '</tr>').join('') || '<tr><td colspan="11" class="muted">Nothing here.</td></tr>') +
    '</tbody>' + (lrs.length ? '<tfoot><tr><td colspan="6">' + lrs.length + ' LRs</td><td class="n">' + lrs.reduce((a, r) => a + r.pkgs, 0) + '</td><td></td><td class="n">' + num(lrs.reduce((a, r) => a + r.total, 0)) + '</td><td colspan="2"></td></tr></tfoot>' : '') + '</table></div>';
}
main.addEventListener('click', e => { const tr = e.target.closest('tr.click'); if (tr && !e.target.closest('button,a,input')) location.hash = '#/lr/' + encodeURIComponent(tr.dataset.no); });

/* ---------- trucks coming in ---------- */
ROUTES.incoming = async (_, q) => {
  const dest = boss() ? Number(q.get('dest') || 0) : B.branch;
  const [a, b] = await Promise.all([get('ls/list?status=dispatched' + (dest ? '&dest=' + dest : '')), get('ls/list?status=short' + (dest ? '&dest=' + dest : ''))]);
  const all = a.ls.concat(b.ls);
  main.innerHTML = '<div class="row" style="justify-content:space-between"><h1>Trucks coming in</h1>' + (boss() ? '<label class="f" style="flex:0 1 260px"><span>To branch</span><select id="iD">' + branchOpts(dest, { all: true }) + '</select></label>' : '') + '</div>' +
    '<div class="tbl"><table><thead><tr><th>Loading sheet</th><th>Date</th><th>From</th><th>To</th><th>Truck</th><th>Driver</th><th class="n">LRs</th><th class="n">Pkgs</th><th class="n">Balance hire</th><th></th></tr></thead><tbody>' +
    (all.map(s => '<tr><td><a href="#/ls/' + s.id + '"><b>' + esc(s.no) + '</b></a>' + (s.status === 'short' ? ' <span class="err">' + s.short + ' short</span>' : '') + '</td><td>' + dmy(s.day) + '</td><td>' + esc(s.frmName) + '</td><td>' + esc(s.destName) + '</td><td>' + esc(s.vehicle) + '</td><td>' + esc(s.driver || '') + ' ' + esc(s.driverPhone || '') + '</td><td class="n">' + s.lrCount + '</td><td class="n">' + s.pkgs + '</td><td class="n">' + num(s.balance - (s.balancePaid || 0)) + '</td><td>' +
      (s.status === 'dispatched' ? '<a href="#/recv/' + s.id + '"><button>Receive</button></a>' : '<a href="#/delivery">See short LRs</a>') + '</td></tr>').join('') || '<tr><td colspan="10" class="muted">No trucks on the way.</td></tr>') + '</tbody></table></div>';
  if ($('#iD')) $('#iD').onchange = e => { location.hash = '#/incoming?dest=' + e.target.value; };
};
ROUTES.recv = async parts => {
  const d = await get('ls/get?id=' + Number(parts[0])), s = d.ls, lrs = d.lrs.filter(r => r.status === 'dispatched');
  main.innerHTML = '<h1>Receive ' + esc(s.no) + ' · ' + esc(s.vehicle) + '</h1><p class="muted">From ' + esc(s.frmName) + ' to ' + esc(s.destName) + '. Untick any LR that is not on the truck: it is marked SHORT, and you can receive it later when it comes.</p>' +
    '<div class="card"><table><thead><tr><th><input type="checkbox" id="all" checked></th><th>LR</th><th>Consignor</th><th>Consignee</th><th class="n">Pkgs</th><th>Type</th><th class="n">Amount</th></tr></thead><tbody>' +
    lrs.map(r => '<tr><td><input type="checkbox" class="pick" value="' + r.id + '" checked></td><td>' + esc(r.no) + '</td><td>' + esc(r.cnorName) + '</td><td>' + esc(r.cneeName) + '</td><td class="n">' + r.pkgs + '</td><td>' + payTag(r.pay) + '</td><td class="n">' + num(r.total) + '</td></tr>').join('') + '</tbody></table>' +
    '<div class="row" style="margin-top:12px"><label class="f s"><span>Hire balance paid now ₹</span><input id="rB" type="number" min="0" value="' + (s.balance || 0) + '"></label><label class="f w"><span>Remarks</span><input id="rR"></label></div>' +
    '<div class="actions"><button class="sun" id="go">Receive truck</button><a href="#/incoming" style="align-self:center">Back</a></div></div>';
  $('#all').onchange = e => document.querySelectorAll('.pick').forEach(i => { i.checked = e.target.checked; });
  $('#go').onclick = e => run(e.target, async () => {
    const r = await post('ls/receive', { id: s.id, lrs: [...document.querySelectorAll('.pick:checked')].map(i => Number(i.value)), balancePaid: $('#rB').value, remarks: $('#rR').value });
    toast(r.short ? 'Received. ' + r.short + ' LR(s) marked SHORT' : 'Truck received'); location.hash = '#/delivery';
  });
};

/* ---------- delivery ---------- */
function deliverDialog(lr) {
  const dlg = document.createElement('dialog'); const due = lr.pay === 'TOPAY' ? lr.total : 0;
  dlg.innerHTML = '<h2 style="margin-top:0">Deliver LR ' + esc(lr.no) + '</h2><p>' + esc(lr.cneeName) + ' · ' + lr.pkgs + ' packages · ' + payTag(lr.pay) + '</p>' +
    '<div class="row"><label class="f w"><span>Goods taken by</span><input id="xN" value="' + esc(lr.cneeName) + '"></label><label class="f"><span>Phone</span><input id="xP" value="' + esc(lr.cneePhone || '') + '"></label></div>' +
    '<div class="row"><label class="f"><span>ID proof (optional)</span><input id="xI"></label><label class="f s"><span>Extra ₹ (godown rent etc.)</span><input id="xE" type="number" min="0"></label><label class="f s"><span>Discount ₹</span><input id="xD" type="number" min="0"></label><label class="f s"><span>Paid by</span><select id="xM"><option>Cash</option><option>UPI</option></select></label></div>' +
    '<div class="total" id="xT"></div><div class="actions"><button class="sun" id="xGo">Deliver</button><button class="ghost" id="xNo">Close</button></div>';
  document.body.appendChild(dlg); dlg.showModal();
  const t = () => { dlg.querySelector('#xT').textContent = 'Collect ' + rs(due + (Number(dlg.querySelector('#xE').value) || 0) - (Number(dlg.querySelector('#xD').value) || 0)); };
  dlg.querySelector('#xE').oninput = t; dlg.querySelector('#xD').oninput = t; t();
  dlg.querySelector('#xNo').onclick = () => { dlg.close(); dlg.remove(); };
  dlg.querySelector('#xGo').onclick = e => run(e.target, async () => {
    const r = await post('deliver', { id: lr.id, receiver: dlg.querySelector('#xN').value, phone: dlg.querySelector('#xP').value, idProof: dlg.querySelector('#xI').value, extra: dlg.querySelector('#xE').value, discount: dlg.querySelector('#xD').value, mode: dlg.querySelector('#xM').value });
    dlg.close(); dlg.remove(); toast('Delivered' + (r.collected ? ', collected ' + rs(r.collected) : '')); route();
  });
}
ROUTES.delivery = async (_, q) => {
  const dest = boss() ? Number(q.get('dest') || 0) : B.branch;
  const [a, b] = await Promise.all([get('lrs?status=received' + (dest ? '&dest=' + dest : '')), get('lrs?status=dispatched' + (dest ? '&dest=' + dest : ''))]);
  const short = b.lrs.filter(r => r.short);
  main.innerHTML = '<div class="row" style="justify-content:space-between"><h1>Delivery: goods waiting for the customer</h1>' + (boss() ? '<label class="f" style="flex:0 1 260px"><span>At branch</span><select id="vD">' + branchOpts(dest, { all: true }) + '</select></label>' : '') + '</div>' +
    lrTable(a.lrs, { extra: r => '<button class="dl" data-id="' + r.id + '">Deliver</button>' }) +
    (short.length ? '<h2>SHORT: did not come with the truck</h2>' + lrTable(short, { extra: r => '<button class="ghost fd" data-id="' + r.id + '">It arrived</button>' }) : '');
  if ($('#vD')) $('#vD').onchange = e => { location.hash = '#/delivery?dest=' + e.target.value; };
  main.querySelectorAll('.dl').forEach(btn => { btn.onclick = () => deliverDialog(a.lrs.find(r => r.id === Number(btn.dataset.id))); });
  main.querySelectorAll('.fd').forEach(btn => { btn.onclick = () => run(btn, async () => { await post('lr/found', { id: Number(btn.dataset.id) }); toast('Received'); route(); }); });
};

/* ---------- TBB bills ---------- */
ROUTES.bills = async (_, q) => {
  const party = Number(q.get('party') || 0), tbbParties = B.parties.filter(p => p.tbb);
  const [rep, invs, lrs] = await Promise.all([get('report?kind=tbb'), get('inv/list' + (party ? '?party=' + party : '')), party ? get('lrs?pay=TBB&unbilled=1&party=' + party) : Promise.resolve({ lrs: [] })]);
  main.innerHTML = '<h1>TBB bills</h1><div class="grid2"><div class="card"><h2 style="margin-top:0">Who owes</h2><table><thead><tr><th>Party</th><th class="n">Not billed</th><th class="n">Billed, due</th></tr></thead><tbody>' +
    (rep.rows.map(r => '<tr class="pp" data-p="' + r.party + '" style="cursor:pointer"><td><a href="#/bills?party=' + r.party + '">' + esc(r.name) + '</a></td><td class="n">' + num(r.unbilled) + ' (' + r.lrs + ' LRs)</td><td class="n">' + num(r.billedDue) + '</td></tr>').join('') || '<tr><td colspan="3" class="muted">Nobody owes anything.</td></tr>') + '</tbody></table></div>' +
    '<div class="card"><h2 style="margin-top:0">Make a bill</h2><label class="f"><span>Party</span><select id="bP"><option value="">— pick a TBB party —</option>' + tbbParties.map(p => '<option value="' + p.id + '"' + (p.id === party ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select></label>' +
    (party ? (lrs.lrs.length ? '<div class="tbl" style="margin-top:10px"><table><thead><tr><th><input type="checkbox" id="all" checked></th><th>LR</th><th>Date</th><th>To</th><th class="n">Amount</th></tr></thead><tbody>' + lrs.lrs.map(r => '<tr><td><input type="checkbox" class="pick" value="' + r.id + '" checked></td><td>' + esc(r.no) + '</td><td>' + dmy(r.day) + '</td><td>' + esc(r.destName) + '</td><td class="n">' + num(r.total) + '</td></tr>').join('') + '</tbody></table></div>' +
      (boss() ? '<div class="actions"><button class="sun" id="mk">Make bill</button></div>' : '<p class="muted">Only the owner or a manager makes bills.</p>') : '<p class="muted">No unbilled TBB LRs for this party.</p>') : '') + '</div></div>' +
    '<h2>Bills</h2><div class="tbl"><table><thead><tr><th>Bill</th><th>Date</th><th>Party</th><th class="n">Total</th><th class="n">Paid</th><th class="n">Due</th></tr></thead><tbody>' +
    (invs.invs.map(i => '<tr><td><a href="#/inv/' + i.id + '"><b>' + esc(i.no) + '</b></a></td><td>' + dmy(i.day) + '</td><td>' + esc(i.partyName) + '</td><td class="n">' + num(i.total) + '</td><td class="n">' + num(i.paid) + '</td><td class="n">' + (i.total - i.paid > 0 ? '<b>' + num(i.total - i.paid) + '</b>' : 'Paid') + '</td></tr>').join('') || '<tr><td colspan="6" class="muted">No bills yet.</td></tr>') + '</tbody></table></div>';
  $('#bP').onchange = e => { location.hash = '#/bills?party=' + e.target.value; };
  if ($('#all')) $('#all').onchange = e => document.querySelectorAll('.pick').forEach(i => { i.checked = e.target.checked; });
  if ($('#mk')) $('#mk').onclick = e => run(e.target, async () => { const r = await post('inv', { party, lrs: [...document.querySelectorAll('.pick:checked')].map(i => Number(i.value)) }); toast('Bill ' + r.no + ' made: ' + rs(r.total)); location.hash = '#/inv/' + r.id; });
};
function invDoc(i, lrs) {
  const c = B.co;
  return '<div class="doc"><div class="hd"><div><h2>' + esc(c.name) + '</h2><div>' + esc(c.address || '') + (c.phone ? ' · Ph ' + esc(c.phone) : '') + (c.gst ? ' · GST ' + esc(c.gst) : '') + '</div></div><div style="text-align:right"><b style="font-size:16px">BILL ' + esc(i.no) + '</b><br>Date ' + dmy(i.day) + '</div></div>' +
    '<div class="box" style="margin:6px 0"><b>To:</b> ' + esc(i.party.name) + (i.party.address ? ', ' + esc(i.party.address) : '') + (i.party.city ? ', ' + esc(i.party.city) : '') + (i.party.gst ? ' · GST ' + esc(i.party.gst) : '') + '</div>' +
    '<table><thead><tr><th>#</th><th>LR</th><th>Date</th><th>From → To</th><th>Consignee</th><th>Pkgs</th><th>Amount</th></tr></thead><tbody>' +
    lrs.map((r, n) => '<tr><td>' + (n + 1) + '</td><td>' + esc(r.no) + '</td><td>' + dmy(r.day) + '</td><td>' + esc(r.frmName) + ' → ' + esc(r.destName) + '</td><td>' + esc(r.cneeName) + '</td><td>' + r.pkgs + '</td><td style="text-align:right">' + num(r.total) + '</td></tr>').join('') +
    '<tr><td colspan="6"><b>Total</b></td><td style="text-align:right"><b>' + rs(i.total) + '</b></td></tr>' + (i.paid ? '<tr><td colspan="6">Received</td><td style="text-align:right">' + rs(i.paid) + '</td></tr><tr><td colspan="6"><b>Due</b></td><td style="text-align:right"><b>' + rs(i.total - i.paid) + '</b></td></tr>' : '') + '</tbody></table>' +
    '<div class="sign"><span></span><span></span><span>For ' + esc(c.name) + '</span></div></div>';
}
ROUTES.inv = async (parts, q) => {
  const d = await get('inv/get?id=' + Number(parts[0])), i = d.inv, due = Math.round((i.total - i.paid) * 100) / 100;
  main.innerHTML = '<div class="row" style="justify-content:space-between"><h1>Bill ' + esc(i.no) + ' · ' + esc(i.party.name) + '</h1><div class="actions" style="margin:0"><button class="sun" id="pr">Print bill</button></div></div>' +
    '<div class="card">Total <b>' + rs(i.total) + '</b> · Received ' + rs(i.paid) + ' · <b>Due ' + rs(due) + '</b>' +
    ((i.pays || []).length ? '<ul class="hist" style="margin-top:8px">' + i.pays.map(p => '<li>' + when(p.at) + ' — ' + rs(p.amount) + ' ' + esc(p.mode) + (p.ref ? ' (' + esc(p.ref) + ')' : '') + ' at ' + esc(bname(p.branch)) + '</li>').join('') + '</ul>' : '') +
    (due > 0 ? '<div class="row" style="margin-top:10px"><label class="f s"><span>Amount ₹</span><input id="pA" type="number" min="0" value="' + due + '"></label><label class="f s"><span>Mode</span><select id="pM"><option>Cash</option><option>UPI</option><option>Cheque</option><option>Bank</option></select></label><label class="f"><span>Cheque / UTR no.</span><input id="pR"></label>' +
      (boss() ? '<label class="f"><span>Money came to</span><select id="pB">' + branchOpts(i.branch) + '</select></label>' : '') + '<button id="pGo">Record payment</button></div>' : '') + '</div>' + lrTable(d.lrs);
  $('#pr').onclick = () => printNow(invDoc(i, d.lrs));
  if ($('#pGo')) $('#pGo').onclick = e => run(e.target, async () => { await post('inv/pay', { id: i.id, amount: $('#pA').value, mode: $('#pM').value, ref: $('#pR').value, branch: $('#pB') ? Number($('#pB').value) : 0 }); toast('Payment saved'); route(); });
};

/* ---------- branch cash book ---------- */
ROUTES.cash = async (_, q) => {
  const br = boss() ? Number(q.get('branch') || homeBranch()) : B.branch, from = q.get('from') || today(), to = q.get('to') || from;
  const d = await get('cashbook?branch=' + br + '&from=' + from + '&to=' + to);
  let bal = d.opening, tin = 0, tout = 0;
  const rows = d.rows.map(r => { const cashOnly = r.mode === 'Cash'; if (r.kind === 'in') tin += r.amount; else tout += r.amount; if (cashOnly) bal += r.kind === 'in' ? r.amount : -r.amount;
    return '<tr><td>' + dmy(r.day) + '</td><td>' + esc(r.head) + '</td><td>' + esc(r.ref || '') + (r.note ? ' · ' + esc(r.note) : '') + '</td><td>' + esc(r.mode) + '</td><td class="n">' + (r.kind === 'in' ? num(r.amount) : '') + '</td><td class="n">' + (r.kind === 'out' ? num(r.amount) : '') + '</td><td class="n">' + num(bal) + '</td><td class="muted">' + esc(r.by) + '</td></tr>'; }).join('');
  main.innerHTML = '<h1>Cash book</h1><div class="card"><div class="row">' + branchPick('cB', br) + '<label class="f s"><span>From</span><input id="cF" type="date" value="' + from + '"></label><label class="f s"><span>To</span><input id="cT" type="date" value="' + to + '"></label><button id="cGo" class="ghost">Show</button><button id="cPr" class="ghost">Print</button></div></div>' +
    '<div class="tbl"><table><thead><tr><th>Date</th><th>What</th><th>Ref</th><th>Mode</th><th class="n">In</th><th class="n">Out</th><th class="n">Cash in hand</th><th>By</th></tr></thead><tbody><tr><td colspan="6"><b>Opening cash</b></td><td class="n"><b>' + num(d.opening) + '</b></td><td></td></tr>' + rows +
    '</tbody><tfoot><tr><td colspan="4">Totals</td><td class="n">' + num(tin) + '</td><td class="n">' + num(tout) + '</td><td class="n">' + num(bal) + '</td><td></td></tr></tfoot></table></div>' +
    '<p class="muted">"Cash in hand" counts cash only; UPI, cheque and bank money are listed but not counted in the drawer.</p>' +
    '<div class="card"><h2 style="margin-top:0">Add expense or income</h2><div class="row"><label class="f s"><span>Type</span><select id="eK"><option value="out">Expense</option><option value="in">Income</option></select></label><label class="f"><span>For</span><select id="eH">' + ME.expHeads.map(h => '<option>' + h + '</option>').join('') + '</select></label>' +
    '<label class="f s"><span>Amount ₹</span><input id="eA" type="number" min="0"></label><label class="f s"><span>Mode</span><select id="eM"><option>Cash</option><option>UPI</option><option>Bank</option></select></label><label class="f w"><span>Note</span><input id="eN"></label><button id="eGo" class="sun">Add</button></div></div>';
  const go = () => { location.hash = '#/cash?branch=' + ($('#cB') ? $('#cB').value : br) + '&from=' + $('#cF').value + '&to=' + $('#cT').value; };
  $('#cGo').onclick = go; if ($('#cB')) $('#cB').onchange = go;
  $('#eK').onchange = e => { $('#eH').innerHTML = (e.target.value === 'in' ? ME.incHeads : ME.expHeads).map(h => '<option>' + h + '</option>').join(''); };
  $('#eGo').onclick = e => run(e.target, async () => { await post('cash', { branch: br, kind: $('#eK').value, head: $('#eH').value, amount: $('#eA').value, mode: $('#eM').value, note: $('#eN').value }); toast('Added'); route(); });
  $('#cPr').onclick = () => printNow('<div class="doc"><div class="hd"><h2>' + esc(B.co.name) + ' · Cash book · ' + esc(bname(br)) + '</h2><div>' + dmy(from) + ' to ' + dmy(to) + '</div></div>' + main.querySelector('.tbl').innerHTML + '</div>');
};

/* ---------- reports ---------- */
const REPORTS = [['booking', 'Booking register'], ['delivery', 'Delivery register'], ['stock', 'Goods lying at branch'], ['tbb', 'TBB outstanding'], ['summary', 'Branch summary']];
ROUTES.reports = async (_, q) => {
  const kind = q.get('kind') || 'booking', from = q.get('from') || today(), to = q.get('to') || from, br = boss() ? Number(q.get('branch') || 0) : B.branch;
  const d = await get('report?kind=' + kind + '&from=' + from + '&to=' + to + '&branch=' + br);
  let head = [], body = [];
  if (kind === 'booking' || kind === 'delivery' || kind === 'stock') {
    head = ['LR', 'Date', 'From', 'To', 'Consignor', 'Consignee', 'Pkgs', 'Type', 'Amount', 'Status'].concat(kind === 'delivery' ? ['Delivered', 'Collected'] : []);
    body = d.rows.map(r => [r.no, dmy(r.day), r.frmName, r.destName, r.cnorName, r.cneeName, r.pkgs, PAYNAME[r.pay], r.total, r.status].concat(kind === 'delivery' ? [dmy(r.delivery.day), r.delivery.collected] : []));
  } else if (kind === 'tbb') { head = ['Party', 'LRs not billed', 'Not billed ₹', 'Billed, due ₹', 'Total due ₹']; body = d.rows.map(r => [r.name, r.lrs, r.unbilled, r.billedDue, r.unbilled + r.billedDue]); }
  else { head = ['Branch', 'LRs', 'Pkgs', 'Paid ₹', 'To Pay ₹', 'TBB ₹', 'Income ₹', 'Expense ₹', 'Net ₹']; body = d.rows.map(r => [r.branch, r.lrs, r.pkgs, r.PAID, r.TOPAY, r.TBB, r.income, r.expense, r.net]); }
  const isN = v => typeof v === 'number';
  const sums = head.map((h, i) => i && body.length && body.every(r => isN(r[i])) && !/^LRs not|^Pkgs$|^LRs$/.test(h) || /Pkgs|LRs/.test(h) && body.length && body.every(r => isN(r[i])) ? body.reduce((a, r) => a + r[i], 0) : '');
  const cell = (v, h) => isN(v) ? '<td class="n">' + (/Pkgs|LRs/.test(h) ? v : num(v)) + '</td>' : '<td>' + esc(v) + '</td>';
  const table = '<table><thead><tr>' + head.map((h, i) => '<th' + (body.length && isN(body[0][i]) ? ' class="n"' : '') + '>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' + (body.map(r => '<tr>' + r.map((v, i) => cell(v, head[i])).join('') + '</tr>').join('') || '<tr><td colspan="' + head.length + '" class="muted">Nothing for these dates.</td></tr>') +
    '</tbody>' + (body.length ? '<tfoot><tr>' + sums.map((s, i) => i === 0 ? '<td>' + body.length + ' rows</td>' : s === '' ? '<td></td>' : cell(s, head[i])).join('') + '</tr></tfoot>' : '') + '</table>';
  const noDates = kind === 'stock' || kind === 'tbb';
  main.innerHTML = '<h1>Reports</h1><div class="card"><div class="row"><label class="f"><span>Report</span><select id="rK">' + REPORTS.map(([k, n]) => '<option value="' + k + '"' + (k === kind ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>' +
    (noDates ? '' : '<label class="f s"><span>From</span><input id="rF" type="date" value="' + from + '"></label><label class="f s"><span>To</span><input id="rT" type="date" value="' + to + '"></label>') +
    (kind === 'tbb' ? '' : branchPick('rB', br, { all: true })) + '<button id="rGo" class="ghost">Show</button><button id="rPr" class="ghost">Print</button><button id="rCsv" class="ghost">Excel (CSV)</button></div></div><div class="tbl">' + table + '</div>';
  const go = () => { location.hash = '#/reports?kind=' + $('#rK').value + ($('#rF') ? '&from=' + $('#rF').value + '&to=' + $('#rT').value : '') + ($('#rB') ? '&branch=' + $('#rB').value : ''); };
  $('#rGo').onclick = go; $('#rK').onchange = go;
  const title = (REPORTS.find(r => r[0] === kind) || [])[1] + (noDates ? '' : ' · ' + dmy(from) + ' to ' + dmy(to)) + (br ? ' · ' + bname(br) : '');
  $('#rPr').onclick = () => printNow('<div class="doc"><div class="hd"><h2>' + esc(B.co.name) + '</h2><div>' + esc(title) + '</div></div>' + table + '</div>');
  $('#rCsv').onclick = () => { const q2 = v => '"' + String(v).replace(/"/g, '""') + '"'; const csv = [head].concat(body).map(r => r.map(q2).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'FlyFast ' + title.replace(/[^A-Za-z0-9 -]/g, '') + '.csv'; a.click(); };
};

/* ---------- masters ---------- */
ROUTES.masters = async (parts, q) => {
  const tab = parts[0] || 'branches', s = (q.get('s') || '').toLowerCase();
  const tabs = [['branches', 'Branches'], ['parties', 'Parties'], ['people', 'People'], ['company', 'Company'], ['log', 'Log']].filter(t => boss() || t[0] === 'parties');
  let h = '<h1>Masters</h1><div class="paytabs">' + tabs.map(([k, n]) => '<a href="#/masters/' + k + '"><button class="' + (k === tab ? 'on TBB' : '') + '">' + n + '</button></a>').join('') + '</div>';
  if (tab === 'branches') {
    h += '<div class="tbl"><table><thead><tr><th>Name</th><th>Code</th><th>City</th><th>Phone</th><th>Address</th><th>On</th><th></th></tr></thead><tbody>' + B.branches.map(b => '<tr><td><b>' + esc(b.name) + '</b></td><td>' + esc(b.code) + '</td><td>' + esc(b.city || '') + '</td><td>' + esc(b.phone || '') + '</td><td>' + esc(b.address || '') + '</td><td>' + (b.active ? 'Yes' : 'No') + '</td><td><button class="ghost ed" data-id="' + b.id + '">Change</button></td></tr>').join('') + '</tbody></table></div>' +
      '<div class="card" style="margin-top:14px"><h2 style="margin-top:0" id="fT">Add a branch</h2><div class="row"><label class="f"><span>Name</span><input id="fN"></label><label class="f s"><span>Code</span><input id="fC" maxlength="6"></label><label class="f"><span>City</span><input id="fCi"></label><label class="f"><span>Phone</span><input id="fP"></label></div><div class="row"><label class="f w"><span>Address</span><input id="fA"></label><label class="f s"><span>Open</span><select id="fOn"><option value="1">Yes</option><option value="0">No (closed)</option></select></label><button class="sun" id="fGo">Save</button></div></div>';
  } else if (tab === 'parties') {
    const list = B.parties.filter(p => !s || (p.name + ' ' + (p.phone || '') + ' ' + (p.city || '')).toLowerCase().includes(s)).slice(0, 500);
    h += '<div class="row" style="margin-bottom:10px"><label class="f w"><span>Search</span><input id="pS" value="' + esc(s) + '" placeholder="Name, phone or city"></label></div>' +
      '<div class="tbl"><table><thead><tr><th>Name</th><th>Phone</th><th>City</th><th>GST</th><th>TBB</th><th></th></tr></thead><tbody>' + list.map(p => '<tr><td><b>' + esc(p.name) + '</b>' + (p.active ? '' : ' <span class="muted">(off)</span>') + '</td><td>' + esc(p.phone || '') + '</td><td>' + esc(p.city || '') + '</td><td>' + esc(p.gst || '') + '</td><td>' + (p.tbb ? '<span class="pay TBB">TBB</span>' : '') + '</td><td><button class="ghost ed" data-id="' + p.id + '">Change</button></td></tr>').join('') + '</tbody></table></div>' +
      '<div class="card" style="margin-top:14px"><h2 style="margin-top:0" id="fT">Add a party</h2><div class="row"><label class="f w"><span>Name</span><input id="fN"></label><label class="f"><span>Phone</span><input id="fP"></label><label class="f"><span>City</span><input id="fCi"></label><label class="f"><span>GST no.</span><input id="fG"></label></div>' +
      '<div class="row"><label class="f w"><span>Address</span><input id="fA"></label><label class="f"><span>Contact person</span><input id="fCo"></label><label class="f s"><span>TBB (monthly bill)</span><select id="fTbb"' + (boss() ? '' : ' disabled') + '><option value="0">No</option><option value="1">Yes</option></select></label><label class="f s"><span>On</span><select id="fOn"><option value="1">Yes</option><option value="0">No</option></select></label><button class="sun" id="fGo">Save</button></div></div>';
  } else if (tab === 'people') {
    h += '<div class="tbl"><table><thead><tr><th>Name</th><th>Sign-in</th><th>Role</th><th>Branch</th><th></th></tr></thead><tbody>' + B.members.map(m => '<tr><td>' + esc(m.name) + '</td><td>' + esc(m.email || m.user) + '</td><td>' + esc(m.role) + '</td><td>' + (m.role === 'clerk' ? esc(bname(m.branch)) : 'All') + '</td><td>' + (m.role === 'owner' ? '' : '<button class="ghost ed" data-u="' + esc(m.email || m.user) + '" data-r="' + m.role + '" data-b="' + (m.branch || '') + '">Change</button> <button class="bad rm" data-u="' + esc(m.email || m.user) + '">Remove</button>') + '</td></tr>').join('') + '</tbody></table></div>' +
      '<div class="card" style="margin-top:14px"><h2 style="margin-top:0">Add a person</h2><p class="muted">They sign in with their own Trivedi account (trivedipos.com). If they don\'t have one, they sign up first; then add their email here.</p><div class="row"><label class="f w"><span>Their account email</span><input id="mU" type="email"></label><label class="f s"><span>Role</span><select id="mR"><option value="clerk">Clerk (one branch)</option>' + (B.role === 'owner' ? '<option value="manager">Manager (all branches)</option>' : '') + '</select></label><label class="f"><span>Branch</span><select id="mB">' + branchOpts('', { blank: true }) + '</select></label><button class="sun" id="mGo">Save</button></div></div>';
  } else if (tab === 'company') {
    const c = B.co, own = B.role === 'owner';
    h += '<div class="card" style="max-width:720px"><div class="row"><label class="f w"><span>Company name</span><input id="cN" value="' + esc(c.name) + '"' + (own ? '' : ' disabled') + '></label></div><div class="row"><label class="f"><span>Phone</span><input id="cP" value="' + esc(c.phone || '') + '"' + (own ? '' : ' disabled') + '></label><label class="f"><span>GST no.</span><input id="cG" value="' + esc(c.gst || '') + '"' + (own ? '' : ' disabled') + '></label></div>' +
      '<div class="row"><label class="f w"><span>Address (printed on LR and bills)</span><input id="cA" value="' + esc(c.address || '') + '"' + (own ? '' : ' disabled') + '></label></div><div class="row"><label class="f w"><span>Terms printed at the bottom of the LR</span><textarea id="cT" rows="3"' + (own ? '' : ' disabled') + '>' + esc(c.terms || '') + '</textarea></label></div>' + (own ? '<div class="actions"><button class="sun" id="cGo">Save</button></div>' : '<p class="muted">Only the owner can change these.</p>') + '</div>';
  } else if (tab === 'log') {
    const l = await get('log'); h += '<div class="tbl"><table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>' + l.log.map(x => '<tr><td>' + when(x.at) + '</td><td>' + esc(x.by) + '</td><td>' + esc(x.what) + '</td></tr>').join('') + '</tbody></table></div>';
  }
  main.innerHTML = h;
  const reload = async () => { B = await get('boot'); route(); };
  let editId = 0;
  if (tab === 'branches') {
    main.querySelectorAll('.ed').forEach(btn => { btn.onclick = () => { const b = B.branches.find(x => x.id === Number(btn.dataset.id)); editId = b.id; $('#fT').textContent = 'Change ' + b.name; $('#fN').value = b.name; $('#fC').value = b.code; $('#fCi').value = b.city || ''; $('#fP').value = b.phone || ''; $('#fA').value = b.address || ''; $('#fOn').value = b.active ? '1' : '0'; $('#fN').focus(); }; });
    $('#fGo').onclick = e => run(e.target, async () => { await post('branch', { id: editId || undefined, name: $('#fN').value, code: $('#fC').value, city: $('#fCi').value, phone: $('#fP').value, address: $('#fA').value, active: $('#fOn').value === '1' }); toast('Saved'); await reload(); });
  }
  if (tab === 'parties') {
    $('#pS').onchange = e => { location.hash = '#/masters/parties?s=' + encodeURIComponent(e.target.value); };
    main.querySelectorAll('.ed').forEach(btn => { btn.onclick = () => { const p = B.parties.find(x => x.id === Number(btn.dataset.id)); editId = p.id; $('#fT').textContent = 'Change ' + p.name; $('#fN').value = p.name; $('#fP').value = p.phone || ''; $('#fCi').value = p.city || ''; $('#fG').value = p.gst || ''; $('#fA').value = p.address || ''; $('#fCo').value = p.contact || ''; $('#fTbb').value = p.tbb ? '1' : '0'; $('#fOn').value = p.active ? '1' : '0'; $('#fN').focus(); }; });
    $('#fGo').onclick = e => run(e.target, async () => { await post('party', { id: editId || undefined, name: $('#fN').value, phone: $('#fP').value, city: $('#fCi').value, gst: $('#fG').value, address: $('#fA').value, contact: $('#fCo').value, tbb: $('#fTbb').value === '1', active: $('#fOn').value === '1' }); toast('Saved'); await reload(); });
  }
  if (tab === 'people') {
    $('#mR').onchange = e => { $('#mB').disabled = e.target.value !== 'clerk'; };
    main.querySelectorAll('.ed').forEach(btn => { btn.onclick = () => { $('#mU').value = btn.dataset.u; $('#mR').value = btn.dataset.r; $('#mB').value = btn.dataset.b; $('#mB').disabled = btn.dataset.r !== 'clerk'; }; });
    main.querySelectorAll('.rm').forEach(btn => { btn.onclick = () => { if (confirm('Remove ' + btn.dataset.u + ' from ' + B.co.name + '?')) run(btn, async () => { await post('member', { user: btn.dataset.u, remove: true }); toast('Removed'); await reload(); }); }; });
    $('#mGo').onclick = e => run(e.target, async () => { await post('member', { user: $('#mU').value, role: $('#mR').value, branch: Number($('#mB').value) }); toast('Saved'); await reload(); });
  }
  if (tab === 'company' && $('#cGo')) $('#cGo').onclick = e => run(e.target, async () => { await post('co/save', { name: $('#cN').value, phone: $('#cP').value, gst: $('#cG').value, address: $('#cA').value, terms: $('#cT').value }); toast('Saved'); await reload(); });
};

boot().catch(e => { main.innerHTML = '<div class="card err">' + esc(e.message) + '</div>'; });
})();
