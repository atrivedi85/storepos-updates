// Hotel Desk: Setup > "Learning Center" (was "AI: what staff asked and how well IDs are read") (owner and managers only). Loaded after assistant.js.
// Shows ONLY counts and masked question text kept by cloud/src/hotel-learn.js: never an answer, an ID picture, or what was on an ID.
// Every button uses data-al="..." (not data-act). Uses S, api, run, esc, dshort from app.js.
'use strict';
const AL = { d: null, win: 30 };
const alPct = (a, b) => (b ? Math.round(100 * (b - a) / b) + '%' : '–');   // correct % = (filled - wrong) / filled
const alTool = { find_stays: 'Find stays', find_guests: 'Find guests', day_list: 'Arrivals / departures', balances: 'Balances', hotel_numbers: 'Hotel numbers', run_report: 'Reports', housekeeping: 'Housekeeping', dnr_search: 'Do Not Rent', weekly_due: 'Weekly guests due', revenue_by_type: 'Revenue by room type', '(none)': 'No lookup matched' };
const alOut = { none: 'no lookup matched', empty: 'nothing found', problem: 'could not run', error: 'error', answered: 'answered' };
function alSetup() {
  setTimeout(alLoad, 0);
  return '<p class="backl"><a href="#" data-act="setupHome">‹ Setup</a></p><h1>Learning Center</h1><p class="hint">What to improve next: where staff get stuck, what guests and staff write about, and how well the AI does. Names, numbers and e-mails are removed; nothing here says who did what.</p><div id="alBox"><div class="hint">Loading…</div></div>';
}
async function alLoad() { await run(async () => { AL.d = await api('/ailearn'); alDraw(); }); }
function alDraw() {
  const b = $('#alBox'); if (!b || !AL.d) return; const d = AL.d, w = 'd' + AL.win, A = d.asks[w], I = d.ids[w], fn = d.fieldNames;
  const tabs = `<div class="alwin"><button type="button" class="btn sm${AL.win === 30 ? ' blue' : ''}" data-al="win" data-w="30">Last 30 days</button> <button type="button" class="btn sm${AL.win === 90 ? ' blue' : ''}" data-al="win" data-w="90">Last 90 days</button></div>`;
  const t = A.totals, rated = t.up + t.down;
  const asks = `<div class="card"><h2>What staff asked</h2><p class="hint">Questions typed into Ask Hotel Desk that it could not answer, found nothing for, or that got a thumbs down. Similar questions are grouped. Numbers, names and e-mails are removed before a question is kept, and the answers are never kept. Use this to see which lookups to add next.</p>
    <p><b>${t.asked}</b> questions · <b>${t.answered}</b> answered · <b>${t.empty}</b> found nothing · <b>${t.none}</b> no lookup matched · <b>${t.ai_off}</b> while the AI PC was off · helpful: <b>${t.up}</b> 👍 / <b>${t.down}</b> 👎${rated ? ' (' + Math.round(100 * t.up / rated) + '% helpful)' : ''}</p>
    ${A.groups.length ? `<div class="wrap"><table class="alask"><tr><th>Question (similar ones grouped)</th><th class="n">Times</th><th>Last asked</th><th>What happened</th><th>What they wanted</th></tr>${A.groups.map(g => `<tr><td>${esc(g.text)}</td><td class="n">${g.count}</td><td>${g.last ? esc(dshort(g.last)) : ''}</td><td>${Object.entries(g.outcomes).map(([k, v]) => esc((alOut[k] || k) + (v > 1 ? ' ×' + v : ''))).join(', ')}${g.down ? ' · 👎 ×' + g.down : ''}${g.tools.length ? '<br><span class="hint">tried: ' + g.tools.map(x => esc(alTool[x] || x)).join(', ') + '</span>' : ''}</td><td>${g.wants.map(esc).join('<br>')}</td></tr>`).join('')}</table></div>` : '<p class="hint">Nothing yet. Everything that was asked got an answer, or nobody has asked.</p>'}
    ${A.tools.length ? `<h3>Which lookups are used</h3><div class="wrap"><table><tr><th>Lookup</th><th class="n">Used</th><th class="n">Found nothing</th><th class="n">👍</th><th class="n">👎</th></tr>${A.tools.map(x => `<tr><td>${esc(alTool[x.tool] || x.tool)}</td><td class="n">${x.count}</td><td class="n">${x.empty}</td><td class="n">${x.up}</td><td class="n">${x.down}</td></tr>`).join('')}</table></div>` : ''}</div>`;
  const keys = Object.keys(fn), cell = f => f.filled ? `<td class="n${f.filled >= 3 && f.wrong * 100 >= d.rule.pct * f.filled ? ' alwarn' : ''}">${alPct(f.wrong, f.filled)}<br><span class="hint">${f.wrong} of ${f.filled} changed</span></td>` : '<td class="n hint">–</td>';
  const ids = `<div class="card"><h2>How well the AI reads IDs</h2><p class="hint">When the desk changes a box the AI filled in before checking in, only the name of the box and the state that issued the ID are counted. What was on the ID, and the picture, are never used for this. The share shown is how often the AI's box was left as it was.</p>
    ${I.reads ? `<p><b>${I.reads}</b> IDs read by the AI and saved by the desk.</p><div class="wrap"><table class="alid"><tr><th>ID</th><th class="n">Reads</th>${keys.map(k => `<th class="n">${esc(fn[k])}</th>`).join('')}</tr>
      <tr class="alall"><td><b>All IDs</b></td><td class="n">${I.reads}</td>${keys.map(k => cell(I.fields[k])).join('')}</tr>
      ${I.states.map(s => `<tr><td>${esc(s.state === '??' ? 'State not known' : s.state)}${s.idType ? ' · ' + esc(s.idType) : ''}</td><td class="n">${s.reads}</td>${keys.map(k => cell(s.fields[k])).join('')}</tr>`).join('')}</table></div>` : '<p class="hint">Nothing yet. This fills in as IDs are read with AI Check-in.</p>'}
    <h3>Boxes marked yellow ("check this") on the AI card right now</h3>
    ${d.weak.length ? `<ul>${d.weak.map(x => `<li><b>${esc(x.state)}</b>: ${x.fields.map(f => esc(fn[f])).join(', ')}</li>`).join('')}</ul>` : '<p class="hint">None. A box turns yellow when it was changed in ' + d.rule.pct + '% or more of the last ' + d.rule.last + ' reads for a state (with at least ' + d.rule.minFilled + ' reads and ' + d.rule.minWrong + ' changes).</p>'}
    <h3>Hints sent to the AI with each picture</h3><p class="hint">Short sentences about where things are printed on a card. They are kept in the program (cloud/src/hotel-ai-hints.js) and can only be changed by whoever looks after the website, not by guest data.</p>
    <ul>${d.hints.general.map(x => `<li>${esc(x)}</li>`).join('')}${Object.entries(d.hints.states).map(([st, o]) => Object.values(o).map(x => `<li><b>${esc(st)}</b>: ${esc(x)}</li>`).join('')).join('')}</ul></div>`;
  const U = (d.ux || {})[w] || { errors: [], cancels: [], backs: [], screens: [] }, T = (d.talk || {})[w] || { guests: [], staff: [], guestMsgs: 0, staffMsgs: 0 };
  const tbl = (rows, head, cell) => rows.length ? `<div class="wrap"><table class="alux"><tr>${head}</tr>${rows.map(cell).join('')}</table></div>` : '<p class="hint">Nothing yet. This fills in as the desk works.</p>';
  const stuck = `<div class="card" id="alStuck"><h2>Where staff get stuck</h2><p class="hint">Red messages and errors the screens showed, New Reservation / Walk-In windows closed before booking, and BACK used in those steps. A message shown many times usually means a screen is confusing.</p>
    <h3>Messages shown most</h3>${tbl(U.errors, '<th>Where</th><th>Message</th><th class="n">Times</th><th>Last</th>', x => `<tr><td>${esc(x.place)}</td><td>${esc(x.msg)}</td><td class="n">${x.n}</td><td>${esc(dshort(x.last))}</td></tr>`)}
    <h3>Reservations started but not finished</h3>${tbl(U.cancels, '<th>Closed on</th><th class="n">Times</th><th>Last</th>', x => `<tr><td>${esc(x.place)}</td><td class="n">${x.n}</td><td>${esc(dshort(x.last))}</td></tr>`)}
    <h3>Went back a step</h3>${tbl(U.backs, '<th>From / to</th><th class="n">Times</th><th>Last</th>', x => `<tr><td>${esc(x.place)}</td><td class="n">${x.n}</td><td>${esc(dshort(x.last))}</td></tr>`)}
    <h3>Screens used most</h3>${tbl(U.screens.slice(0, 20), '<th>Screen</th><th class="n">Opened</th><th>Last</th>', x => `<tr><td>${esc(x.place)}</td><td class="n">${x.n}</td><td>${esc(dshort(x.last))}</td></tr>`)}</div>`;
  const talkT = (rows, n, what) => `<p><b>${n}</b> ${what} in this time.</p>` + tbl(rows, '<th>Message (similar ones grouped)</th><th class="n">Times</th><th>Last</th>', x => `<tr><td>${esc(x.text)}</td><td class="n">${x.count}</td><td>${esc(dshort(x.last))}</td></tr>`);
  const talk = `<div class="card" id="alTalk"><h2>What guests ask</h2><p class="hint">Messages guests sent (booking sites and texts), grouped when they say the same thing. Good for the booking page, the pre-check-in e-mail and the AI's answers.</p>${talkT(T.guests, T.guestMsgs, 'guest messages')}</div>
    <div class="card"><h2>What staff talk about</h2><p class="hint">Staff Chat messages grouped the same way: things that keep coming up may need a button or a rule.</p>${talkT(T.staff, T.staffMsgs, 'Staff Chat messages')}</div>`;
  b.innerHTML = tabs + alPos(d.pos, AL.win) + stuck + talk + asks + ids + `<p class="hint">Kept for ${d.keepDays} days, then deleted. Not included in the downloadable backup.</p>`;
}
// Store POS daily totals (numbers only, sent by the store PC): shown only to a login whose e-mail owns or manages a store.
const alMoney = n => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function alPos(stores, win) {
  if (stores === null) return '<div class="card" id="alPos"><h2>Store POS sales</h2><p class="hint">The store totals could not be loaded right now. Try again in a minute.</p></div>';
  if (!stores || !stores.length) return '';
  const cut = new Date(Date.now() - win * 864e5).toISOString().slice(0, 10);
  return stores.map(st => {
    const days = (st.days || []).filter(d => d.day >= cut), sum = k => days.reduce((a, d) => a + (Number(d[k]) || 0), 0);
    const add = (into, o, f) => { for (const [k, v] of Object.entries(o || {})) into[k] = (into[k] || 0) + f(v); return into; };
    const pay = days.reduce((a, d) => add(a, d.pay, v => Number(v) || 0), {}), cats = days.reduce((a, d) => add(a, d.cats, v => Number(v && v.net) || 0), {}), hours = Array(24).fill(0);
    const top = {}; for (const d of days) { for (const x of d.top || []) { const t = top[x.name] = top[x.name] || { qty: 0, net: 0 }; t.qty += Number(x.qty) || 0; t.net += Number(x.net) || 0; } (d.hours || []).forEach((n, i) => hours[i] += Number(n) || 0); }
    const sales = sum('sales'), amt = sum('amount'), hmax = Math.max(1, ...hours), list = (o, f) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (!days.length) return `<div class="card alpos"><h2>Store POS sales: ${esc(st.name)}</h2><p class="hint">No totals yet. On the store PC: Settings, Trivedi account, tick "Send daily sales totals to my account" (Store POS 1.21 or newer).</p></div>`;
    return `<div class="card alpos" id="alPos"><h2>Store POS sales: ${esc(st.name)}</h2><p class="hint">Daily totals sent by the store PC: numbers only, never a customer, card or cashier.${st.seen ? ' Store PC last seen ' + esc(new Date(st.seen).toLocaleString()) + '.' : ''}</p>
      <p><b>${sales}</b> sales · <b>${alMoney(amt)}</b> · average <b>${alMoney(sales ? amt / sales : 0)}</b> · refunds <b>${sum('refunds')}</b> (${alMoney(sum('refundAmt'))}) · tax <b>${alMoney(sum('tax'))}</b> · discounts <b>${alMoney(sum('discount'))}</b></p>
      <div class="wrap"><table class="alux"><tr><th>Day</th><th class="n">Sales</th><th class="n">Amount</th><th class="n">Refunds</th></tr>${days.slice().reverse().slice(0, 14).map(d => `<tr><td>${esc(dshort(d.day))}</td><td class="n">${d.sales}</td><td class="n">${alMoney(d.amount)}</td><td class="n">${d.refunds ? alMoney(d.refundAmt) : '–'}</td></tr>`).join('')}</table></div>
      <h3>Best sellers</h3>${Object.keys(top).length ? `<div class="wrap"><table class="alux"><tr><th>Item</th><th class="n">Sold</th><th class="n">Amount</th></tr>${Object.entries(top).sort((a, b) => b[1].qty - a[1].qty).slice(0, 10).map(([n, t]) => `<tr><td>${esc(n)}</td><td class="n">${Math.round(t.qty * 100) / 100}</td><td class="n">${alMoney(t.net)}</td></tr>`).join('')}</table></div>` : '<p class="hint">–</p>'}
      <h3>By category</h3><div class="wrap"><table class="alux"><tr><th>Category</th><th class="n">Amount</th></tr>${list(cats).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${alMoney(v)}</td></tr>`).join('')}</table></div>
      <h3>How customers pay</h3><p>${list(pay).map(([k, v]) => `${esc(k)} <b>${alMoney(v)}</b>`).join(' · ') || '–'}</p>
      <h3>Busy hours</h3><div class="alhours">${hours.map((n, i) => `<span title="${i}:00 · ${n} sales"><i style="height:${Math.round(40 * n / hmax)}px"></i>${i % 3 ? '' : (i % 12 || 12) + (i < 12 ? 'a' : 'p')}</span>`).join('')}</div></div>`;
  }).join('');
}
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-al]'); if (!el) return; e.preventDefault();
  if (el.dataset.al === 'win') { AL.win = +el.dataset.w === 90 ? 90 : 30; alDraw(); }
});
