// Shop Schedule & Bonus: the screens. The maths is in calc.js (checked against the Excel workbook by shopbonus/test).
// Everything is kept on this device only: in the Android app through window.ShopAndroid (a file inside the app),
// in a normal browser in localStorage. Nothing is sent anywhere.
'use strict';
(() => {
  const C = window.Calc, N = C.N, isNum = C.isNum;
  const Native = window.ShopAndroid || null;
  const KEY = 'shopbonus.v1';
  const $ = (q, el) => (el || document).querySelector(q);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- dates ----------
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], DOWL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dateAt = (start, plus) => { const [y, m, d] = String(start).split('-').map(Number); return new Date(y, (m || 1) - 1, (d || 1) + plus); };
  const md = (d) => `${MON[d.getMonth()]} ${d.getDate()}`;
  const dmd = (d) => `${DOW[d.getDay()]} ${md(d)}`;
  const weekTitle = (m, w) => `${dmd(dateAt(m.start, w * 7))} to ${dmd(dateAt(m.start, w * 7 + 6))}, ${dateAt(m.start, w * 7 + 6).getFullYear()}`;
  const monthLabel = (m) => `${md(dateAt(m.start, 0))} – ${md(dateAt(m.start, 34))}, ${dateAt(m.start, 34).getFullYear()}`;

  // ---------- number formats (the workbook's own) ----------
  const grp = (x, dp) => x.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const money = (v, dash) => (!isNum(v) ? '' : dash && Math.abs(v) < 0.5 ? '-' : (v < 0 ? '-$' : '$') + grp(Math.round(Math.abs(v)), 0));
  const money2 = (v, dash) => (!isNum(v) ? '' : dash && Math.abs(v) < 0.005 ? '-' : (v < 0 ? '-$' : '$') + grp(Math.abs(v), 2));
  const moneyS = (v) => (!isNum(v) ? '' : Math.abs(v) < 0.5 ? '$0' : (v < 0 ? '-$' : '+$') + grp(Math.round(Math.abs(v)), 0));
  const pct = (v) => (!isNum(v) ? '' : (v * 100).toFixed(1) + '%');
  const pctS = (v) => (!isNum(v) ? '' : Math.abs(v) < 0.0005 ? '0.0%' : (v < 0 ? '-' : '+') + (Math.abs(v) * 100).toFixed(1) + '%');
  const hrs = (v, dash) => (!isNum(v) ? '' : dash && Math.abs(v) < 0.05 ? '-' : v.toFixed(1));
  const hrsS = (v) => (!isNum(v) ? '' : Math.abs(v) < 0.05 ? '0.0' : (v < 0 ? '-' : '+') + Math.abs(v).toFixed(1));
  const time = (mins) => { if (!isNum(mins)) return ''; const h = Math.floor(mins / 60), m = mins % 60; return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  const hhmm = (mins) => (isNum(mins) ? `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}` : '');
  const fromHhmm = (s) => { const m = /^(\d{1,2}):(\d{2})/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };

  // ---------- saved data ----------
  function fresh() {
    const t = new Date(); t.setDate(t.getDate() - ((t.getDay() + 4) % 7));      // the Wednesday of this week (the workbook's week starts on Wednesday)
    const m = C.newMonth(iso(t));
    return { v: 1, store: C.defaultStore(), rules: C.defaultRules(), months: [m], cur: m.id };
  }
  function tidy(s) {       // make an old or hand-edited backup safe to use
    if (!s || typeof s !== 'object' || !Array.isArray(s.months) || !s.months.length) return null;
    s.store = Object.assign(C.defaultStore(), s.store || {});
    const dr = C.defaultRules(); s.rules = Object.assign(dr, s.rules || {});
    if (!Array.isArray(s.rules.groups) || s.rules.groups.length !== 4) s.rules.groups = C.defaultRules().groups;
    for (const m of s.months) {
      const base = C.newMonth(m.start || iso(new Date()));
      for (const k of Object.keys(base)) if (m[k] === undefined) m[k] = base[k];
      m.people.forEach((p) => { if (!Array.isArray(p.w) || p.w.length !== 5) p.w = C.emptyShifts(); });
    }
    if (!s.months.some((m) => m.id === s.cur)) s.cur = s.months[s.months.length - 1].id;
    return s;
  }
  function load() {
    let raw = null;
    try { raw = Native ? Native.load() : localStorage.getItem(KEY); } catch (e) { raw = null; }
    try { return tidy(JSON.parse(raw)) || fresh(); } catch (e) { return fresh(); }
  }
  let S = load(), saveT = 0;
  const flush = () => { clearTimeout(saveT); saveT = 0; const j = JSON.stringify(S); try { if (Native) Native.save(j); else localStorage.setItem(KEY, j); } catch (e) { toast('Could not save on this device.'); } };
  const save = () => { clearTimeout(saveT); saveT = setTimeout(flush, 300); };
  addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  const cur = () => S.months.find((m) => m.id === S.cur) || S.months[0];

  // ---------- small UI helpers ----------
  let tab = 'start', rulesOpen = false, toastT = 0;
  const TABS = [['start', 'START HERE'], ['w0', 'WEEK 1'], ['w1', 'WEEK 2'], ['w2', 'WEEK 3'], ['w3', 'WEEK 4'], ['w4', 'WEEK 5'], ['food', 'FOOD COST'], ['month', 'MONTH'], ['day', 'DAY CHECK'], ['rules', 'BONUS RULES']];
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), 2600); }
  function sheet(html) { $('#sheetCard').innerHTML = html; $('#sheet').classList.remove('hidden'); }
  function closeSheet() { $('#sheet').classList.add('hidden'); $('#sheetCard').innerHTML = ''; }
  $('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
  // an input bound to the saved data: k = path, t = how to read it
  const shown = (v, t) => (v === '' || v === null || v === undefined ? '' : t === 'pct' ? String(+(v * 100).toFixed(4)) : String(v));
  const inp = (k, t, v, extra) => `<input class="in ${t === 'text' ? '' : 'num'} ${extra && extra.cls || ''}" data-k="${k}" data-t="${t}" value="${esc(shown(v, t))}"` +
    (t === 'text' ? ` type="text" maxlength="60" autocomplete="off"` : t === 'date' ? ` type="date"` : ` type="text" inputmode="decimal" autocomplete="off"`) +
    `${extra && extra.ph ? ` placeholder="${esc(extra.ph)}"` : ''}${extra && extra.oc ? ` data-oc="${extra.oc}" data-b="in num"` : ''}${extra && extra.re ? ' data-re="1"' : ''}${extra && extra.dis ? ' disabled' : ''} aria-label="${esc(extra && extra.label || k)}">`;
  const o = (key, base, tag) => `<${tag || 'span'} data-o="${key}" data-b="${base || ''}" class="${base || ''}"></${tag || 'span'}>`;
  function target(path) {      // 'store.pay' / 'm.sales.2' / 'm.people.3.name' / 'rules.groups.0.s1'
    const parts = path.split('.'); let obj = parts[0] === 'store' ? S.store : parts[0] === 'rules' ? S.rules : cur();
    for (let i = 1; i < parts.length - 1; i++) obj = obj[parts[i]];
    return [obj, parts[parts.length - 1]];
  }
  function readInput(el) {
    const t = el.dataset.t, raw = el.value.trim();
    if (t === 'text' || t === 'date') return raw;
    const x = parseFloat(raw.replace(/[$,%\s]/g, ''));
    if (!isFinite(x)) return '';
    return t === 'pct' ? x / 100 : x;
  }

  // ---------- pages ----------
  const VIEW = {}, PAINT = {};

  VIEW.start = (m) => {
    const s = S.store, d0 = dateAt(m.start, 0);
    return `<h1>Schedule · Food cost · Bonus</h1><p class="sub">Type only in the YELLOW boxes. Grey boxes fill themselves.</p>
    <div class="card"><h2 class="navy">STEP 1 — ABOUT YOUR STORE (type once)</h2>
      <div class="field"><label>Store name</label>${inp('store.name', 'text', s.name, { re: 1, label: 'Store name' })}</div>
      <div class="field"><label>Store #</label>${inp('store.num', 'text', s.num, { label: 'Store number' })}<small>${o('groupNote')}</small></div>
      <div class="field"><label>Week 1 starts on (first day of the week)</label>${inp('m.start', 'date', m.start, { re: 1, label: 'Week 1 starts on' })}<small>Other weeks follow by themselves. This month: ${esc(monthLabel(m))}.</small></div>
      <div class="field"><label>Average pay per hour ($)</label>${inp('store.pay', 'num', s.pay, { label: 'Average pay per hour' })}<small>${o('payNote')}</small></div>
      <div class="field"><label>Labor goal (% of sales)</label>${inp('store.goal', 'pct', s.goal, { label: 'Labor goal percent' })}<small>${o('goalNote')}</small></div>
    </div>
    <div class="card"><h2>STEP 2 — HOW SALES USUALLY SPLIT ACROSS THE WEEK</h2>
      <p class="note" style="margin:0 0 6px">Guess from past weeks. The 7 numbers must add up to 100%.</p>
      ${[0, 1, 2, 3, 4, 5, 6].map((d) => `<div class="field"><label>${DOWL[(d0.getDay() + d) % 7]}</label>${inp('store.split.' + d, 'pct', s.split[d], { label: DOWL[(d0.getDay() + d) % 7] + ' percent of the week' })}</div>`).join('')}
      <div class="field"><label>TOTAL (must be 100%)</label>${o('splitTotal', 'pill')}</div>
    </div>
    <div class="card"><h2>STEP 3 — WARNING COLORS &amp; OVERTIME (change only if your rules change)</h2>
      <div class="field"><label>Hours per person: turn ORANGE at</label>${inp('store.orangeAt', 'num', s.orangeAt, { label: 'Orange at hours' })}<small>hours in one week</small></div>
      <div class="field"><label>Hours per person: turn RED at</label>${inp('store.redAt', 'num', s.redAt, { label: 'Red at hours' })}<small>hours in one week</small></div>
      <div class="field"><label>Overtime pays this many times normal pay</label>${inp('store.otMult', 'num', s.otMult, { label: 'Overtime multiplier' })}<small>used on the MONTH page</small></div>
      <div class="field"><label>'Close to goal' = this many points over goal (%)</label>${inp('store.close', 'pct', s.close, { label: 'Close to goal points' })}<small>labor % turns YELLOW inside this zone, RED above it</small></div>
    </div>
    <div class="card"><h2>HOW TO USE IT</h2><ol class="how">
      <li><b>Before the week:</b> open that WEEK page. Type expected sales and the names, then tap a yellow box to set IN and OUT times.</li>
      <li><b>During the week:</b> open FOOD COST. Type what you spent with each vendor.</li>
      <li><b>End of the week:</b> open MONTH. Type actual sales, hours worked and payroll in the yellow boxes.</li>
      <li><b>End of the month:</b> look at the BONUS box at the bottom of MONTH. Print it from the ⋮ menu.</li>
      <li><b>Next month:</b> tap the dates at the top and choose “Start a new month”. Names and vendors come along.</li></ol>
      <p class="note">Everything stays on this device. Use ⋮ → Save a backup now and then, so a lost phone does not lose your numbers.</p></div>
    <div class="card"><h2>COLOR GUIDE</h2><div class="guide">
      <i style="background:var(--yel)">YELLOW</i><span>You type here</span><i style="background:var(--grey)">GREY</i><span>Fills itself</span>
      <i class="good">GREEN</i><span>Good — at or under goal</span><i class="close">YELLOW-ORANGE</i><span>Close — a little over / warning</span><i class="bad">RED</i><span>Over goal — needs attention</span></div></div>`;
  };
  PAINT.start = (M) => {
    const s = S.store, tot = s.split.reduce((t, x) => t + N(x), 0), ok = Math.round(tot * 1e4) === 1e4;
    return {
      groupNote: !String(s.num).trim() ? 'Picks the right bonus rules (see the BONUS RULES page).' : M.group ? `Store ${s.num} uses bonus group ${M.group}.` : ['This store # is not on the BONUS RULES page (part A). Add it there to get a bonus.', 'pill bad'],
      payNote: N(s.pay) === 0 ? ['<< TYPE THIS FIRST (needed to work out hours)', 'pill close'] : 'Used to turn hours into dollars.',
      goalNote: `At or under ${pct(S.rules.labor[0])} is the bonus grade A level.`,
      splitTotal: ok ? ['OK — adds up to 100%', 'pill good'] : [`NOT 100% — fix the yellow boxes (now ${Math.round(tot * 100)}%)`, 'pill bad'],
    };
  };

  const shiftClass = (s) => { const a = isNum(s[0]), b = isNum(s[1]); if (a !== b) return 'miss'; if (!a) return ''; return s[0] < 660 ? 's1' : s[0] < 840 ? 's2' : s[0] < 960 ? 's3' : 's4'; };
  function weekView(w) {
    return (m) => {
      const s = S.store, days = [0, 1, 2, 3, 4, 5, 6].map((d) => dateAt(m.start, w * 7 + d));
      const row = (label, key) => `<tr><td class="lab stick">${label}</td><td class="g"></td>${days.map((_, d) => o(`${key}.${d}`, 'g', 'td')).join('')}${o(`${key}.7`, 'g', 'td')}<td class="g noprint"></td></tr>`;
      return `<p class="printhead">${esc(s.name || 'Shop')}${s.num ? ' · Store # ' + esc(s.num) : ''}</p>
      <h1>WEEK ${w + 1} — ${esc(weekTitle(m, w))}</h1><p class="sub">1) Type EXPECTED SALES. 2) Type each person's NAME. 3) Tap a yellow box and set the IN and OUT time. Empty = day off.</p>
      <div class="tiles">
        <div class="tile"><span>EXPECTED SALES FOR THE WEEK ($)</span>${inp('m.sales.' + w, 'num', m.sales[w], { label: 'Expected sales for the week' })}</div>
        <div class="tile"><span>Hours on schedule</span>${o('hours', '', 'b')}</div>
        <div class="tile"><span>Hours we can afford</span>${o('afford', '', 'b')}</div>
        <div class="tile"><span>Labor % (goal ${pct(s.goal)})</span>${o('labor', '', 'b')}${o('status', 'pill')}</div>
      </div>
      <div class="legend"><i style="background:var(--s1)">Before 11 AM</i><i style="background:var(--s2)">11 AM – 2 PM</i><i style="background:var(--s3)">2 PM – 4 PM</i><i style="background:var(--s4)">4 PM or later</i>
        <i style="background:var(--warn)">${esc(s.orangeAt)}+ hours</i><i style="background:var(--bad)">${esc(s.redAt)}+ hours</i><i style="background:var(--u18)">Under 18</i><i style="background:var(--miss)">IN or OUT missing</i></div>
      <div class="scroll"><table>
        <thead><tr><th class="navy stick l">NAME</th><th class="navy">UNDER<br>18?</th>${days.map((d) => `<th>${DOW[d.getDay()]}<br>${md(d)}</th>`).join('')}<th class="navy">HOURS</th><th class="navy noprint"></th></tr></thead>
        <tbody>${m.people.map((p, i) => `<tr><td class="stick pad0 ${p.minor ? 'u18' : ''}">${inp(`m.people.${i}.name`, 'text', p.name, { cls: 'name', ph: 'Name', label: 'Name ' + (i + 1) })}</td>
          <td class="c"><input type="checkbox" class="chk" data-minor="${i}" ${p.minor ? 'checked' : ''} aria-label="Under 18"></td>
          ${p.w[w].map((sh, d) => `<td class="pad0"><button type="button" class="sh ${shiftClass(sh)}" data-cell="${i},${d}">${isNum(sh[0]) || isNum(sh[1]) ? `${time(sh[0]) || 'IN ?'}<br>${time(sh[1]) || 'OUT ?'}` : '<em>off</em>'}</button></td>`).join('')}
          ${o('ph.' + i, 'hrs', 'td')}<td class="noprint c"><button type="button" class="x" data-delperson="${i}" aria-label="Remove this person">×</button></td></tr>`).join('')}
          <tr><td class="sec" colspan="11"><span>DAILY CHECK — fills itself</span></td></tr>
          ${row('Expected sales $', 'exp')}${row('Hours we can afford', 'aff')}${row('Hours on the schedule', 'sch')}${row('Hours left to use (red = too many)', 'left')}${row(`Labor % (goal ${pct(s.goal)})`, 'lab')}
        </tbody></table></div>
      <div class="row"><button class="btn pri" data-act="addPerson">+ Add a person</button>${w > 0 ? `<button class="btn" data-act="copyWeek">Copy last week's schedule</button>` : ''}
        <button class="btn" data-act="print">Print this week</button><button class="btn danger" data-act="clearWeek">Clear this week</button></div>`;
    };
  }
  function weekPaint(w) {
    return (M) => {
      const x = M.wk[w], s = S.store, P = {};
      P.hours = hrs(x.hours); P.afford = isNum(x.affordWeek) ? hrs(x.affordWeek) : '–'; P.labor = isNum(x.laborWeek) ? pct(x.laborWeek) : '–';
      P.status = { none: ['Type sales (& pay/hr)', 'pill'], good: ['GOOD — under goal', 'pill good'], close: ['CLOSE — a bit over', 'pill close'], over: ['OVER — cut hours', 'pill over'] }[x.status];
      x.personHours.forEach((h, i) => { P['ph.' + i] = [hrs(h, true), 'hrs' + (h >= N(s.redAt) ? ' r' : h >= N(s.orangeAt) ? ' o' : '')]; });
      for (let d = 0; d < 8; d++) {
        const last = d === 7;
        P[`exp.${d}`] = money(last ? (x.sales === 0 ? '' : x.sales) : x.expDay[d]);
        P[`aff.${d}`] = hrs(last ? x.affordWeek : x.afford[d]);
        P[`sch.${d}`] = hrs(last ? x.hours : x.dayHours[d], true);
        const l = last ? x.leftWeek : x.left[d]; P[`left.${d}`] = [hrs(l), 'g' + (isNum(l) ? (l < 0 ? ' bad' : ' good') : '')];
        const lb = last ? x.laborWeek : x.labor[d];
        P[`lab.${d}`] = [pct(lb), 'g' + (isNum(lb) ? (lb <= N(s.goal) ? ' good' : lb <= N(s.goal) + N(s.close) ? ' close' : ' bad') : '')];
      }
      return P;
    };
  }
  for (let w = 0; w < 5; w++) { VIEW['w' + w] = weekView(w); PAINT['w' + w] = weekPaint(w); }

  VIEW.food = (m) => {
    const wk = [0, 1, 2, 3, 4];
    return `<p class="printhead">${esc(S.store.name || 'Shop')}</p><h1>FOOD COST — what we may spend and what we spent</h1>
    <p class="sub">Type what you spent with each vendor in the yellow SPENT boxes. Budget = vendor goal % × expected sales. RED = spent more than budget.</p>
    ${o('msg', 'msg', 'div')}
    <div class="scroll"><table>
      <thead><tr><th class="navy stick l" rowspan="2">VENDOR<br>(type the name)</th><th class="navy" rowspan="2">GOAL %<br>of sales</th>
        ${wk.map((w) => `<th colspan="2">WEEK ${w + 1}<br>${md(dateAt(m.start, w * 7))} – ${md(dateAt(m.start, w * 7 + 6))}<br>${o('exp.' + w)}<br>${o('act.' + w)}</th>`).join('')}
        <th class="navy" rowspan="2">MONTH<br>SPENT $</th><th class="navy" rowspan="2">MONTH<br>% of sales</th><th class="navy" rowspan="2">vs GOAL<br>(+ = over)</th><th class="navy noprint" rowspan="2"></th></tr>
        <tr>${wk.map(() => '<th>BUDGET $</th><th>SPENT $</th>').join('')}</tr></thead>
      <tbody>${m.vendors.map((v, i) => `<tr><td class="stick pad0">${inp(`m.vendors.${i}.name`, 'text', v.name, { cls: 'name', ph: 'Vendor', label: 'Vendor name' })}</td><td class="pad0">${inp(`m.vendors.${i}.goal`, 'pct', v.goal, { label: 'Vendor goal percent' })}</td>
        ${wk.map((w) => `${o(`b.${i}.${w}`, 'g', 'td')}<td class="pad0">${inp(`m.vendors.${i}.spent.${w}`, 'num', v.spent[w], { oc: `s.${i}.${w}`, label: 'Spent week ' + (w + 1) })}</td>`).join('')}
        ${o('m.' + i, 'g', 'td')}${o('n.' + i, 'g', 'td')}${o('v.' + i, 'g', 'td')}<td class="noprint c">${m.vendors.length > 1 ? `<button type="button" class="x" data-delvendor="${i}" aria-label="Remove this vendor">×</button>` : ''}</td></tr>`).join('')}
        <tr class="tot"><td class="stick l">TOTAL</td>${o('tg', '', 'td')}${wk.map((w) => o('tb.' + w, '', 'td') + o('ts.' + w, '', 'td')).join('')}${o('tm', '', 'td')}${o('tn', '', 'td')}${o('tv', '', 'td')}<td class="noprint"></td></tr>
        <tr><td class="lab stick" colspan="2">FOOD COST % of actual sales</td>${wk.map((w) => `<td class="g c" colspan="2" data-o="fp.${w}" data-b="g c"></td>`).join('')}<td class="g c" colspan="3" data-o="fp.5" data-b="g c"></td><td class="g noprint"></td></tr>
        <tr><td class="lab stick" colspan="2">FOOD GRADE (A best, F worst)</td>${wk.map((w) => `<td class="g c" colspan="2" data-o="fg.${w}" data-b="g c"></td>`).join('')}<td class="g c" colspan="3" data-o="fg.5" data-b="g c"></td><td class="g noprint"></td></tr>
      </tbody></table></div>
    <p class="note" style="margin:-4px 0 12px">Every vendor row counts in food cost, including OTHER.</p>
    <div class="row"><button class="btn pri" data-act="addVendor">+ Add a vendor</button><button class="btn" data-act="print">Print this page</button></div>`;
  };
  const gradeCls = (g) => ({ A: ' good', B: ' gB', C: ' close', F: ' bad' }[g] || '');
  PAINT.food = (M) => {
    const m = cur(), P = {};
    P.msg = M.actualM === 0 ? 'Type ACTUAL sales on the MONTH page and the SPENT boxes, and this line will name the vendor pushing food cost up.'
      : M.worst < 0 ? ['Nobody is over their goal. Nice work.', 'msg good'] : [`${m.vendors[M.worst].name || 'A vendor'} is the vendor furthest over its goal (+${pct(M.worstVs)} of sales).`, 'msg bad'];
    for (let w = 0; w < 5; w++) {
      P['exp.' + w] = M.expected[w] === '' ? 'expected: -' : 'expected ' + money(M.expected[w]);
      P['act.' + w] = N(M.actual[w]) === 0 ? 'actual: -' : 'actual ' + money(M.actual[w]);
      P['tb.' + w] = money(M.budgetT[w], true); P['ts.' + w] = money(M.bought[w], true);
      P['fp.' + w] = pct(M.foodPct[w]); P['fg.' + w] = [M.foodGrade[w], 'g c' + gradeCls(M.foodGrade[w])];
    }
    P['fp.5'] = pct(M.foodPctM); P['fg.5'] = [M.foodGradeM, 'g c' + gradeCls(M.foodGradeM)];
    M.vendors.forEach((v, i) => {
      v.budget.forEach((b, w) => { P[`b.${i}.${w}`] = money(b); const sp = N(m.vendors[i].spent[w]); P[`s.${i}.${w}`] = isNum(b) && b > 0 && sp > b ? 'in num bad' : sp > 0 && isNum(b) ? 'in num good' : 'in num'; });
      P['m.' + i] = money(v.spentM); P['n.' + i] = pct(v.pct); P['v.' + i] = [pctS(v.vs), 'g' + (isNum(v.vs) && v.vs > 0 ? ' bad' : '')];
    });
    P.tg = pct(M.goalT); P.tm = money(M.boughtM, true); P.tn = pct(M.foodPctT); P.tv = pctS(M.foodVsT);
    return P;
  };

  VIEW.month = (m) => {
    const wk = [0, 1, 2, 3, 4];
    const out = (label, key) => `<tr><td class="lab stick">${label}</td>${wk.map((w) => o(`${key}.${w}`, 'g', 'td')).join('')}${o(`${key}.5`, 'g', 'td')}</tr>`;
    const typed = (label, f) => `<tr><td class="lab y stick">${label}</td>${wk.map((w) => `<td class="pad0">${inp(`m.${f}.${w}`, 'num', m[f][w], { label: `${label} week ${w + 1}` })}</td>`).join('')}${o(`${f}.5`, 'g', 'td')}</tr>`;
    const sec = (t) => `<tr><td class="sec" colspan="7"><span>${t}</span></td></tr>`;
    const line = (label, key, noteKey) => `<div class="line"><span>${label}</span>${o(key, '', 'b')}<small>${o(noteKey)}</small></div>`;
    return `<p class="printhead">${esc(S.store.name || 'Shop')}${S.store.num ? ' · Store # ' + esc(S.store.num) : ''} · ${esc(monthLabel(m))}</p>
    <h1>MONTH SCORECARD &amp; BONUS</h1><p class="sub">At the END of each week type the YELLOW boxes. Grades and the bonus work themselves out at the bottom.</p>
    <div class="scroll"><table>
      <thead><tr><th class="navy stick l"></th>${wk.map((w) => `<th>WEEK ${w + 1}<br>ends ${md(dateAt(m.start, w * 7 + 6))}</th>`).join('')}<th class="navy">MONTH<br>total</th></tr></thead>
      <tbody>
        ${sec('SALES')}${out('Expected sales $ (from the WEEK page)', 'exp')}${typed('ACTUAL sales $', 'actual')}${out('Actual minus expected $', 'diff')}${typed('Catering sales $ (already inside actual sales)', 'catering')}
        ${sec('FOOD')}${out('Food bought $ (from the FOOD COST page)', 'bought')}${out('Food cost %', 'fpct')}${out('Food grade', 'fgr')}
        ${sec('PEOPLE COST (LABOR)')}${out('Hours on the schedule (from the WEEK page)', 'sched')}${typed('Regular hours worked', 'reg')}${typed('Overtime hours worked', 'ot')}${out('Hours saved (+) / extra (-) vs schedule', 'saved')}
        ${out('Pay for regular hours $', 'regPay')}${out('Overtime pay $', 'otPay')}${typed('Officer pay $', 'officer')}${out('Employee pay total $', 'empPay')}${typed('Payroll taxes $', 'taxes')}${typed('Payroll tax fees $', 'fees')}
        ${out('TOTAL payroll $', 'payroll')}${out('Labor %', 'lpct')}${out('Labor grade', 'lgr')}
        ${sec('MONEY MISSING &amp; FINES (type as normal positive numbers)')}${typed('Cash SHORT $ (money that was missing)', 'short')}${typed('Fines $ (labor law, fire marshal, health dept)', 'fines')}
        ${sec('BONUS')}${out('Sales pay-out this week $', 'wpay')}
      </tbody></table></div>
    <div class="card bonus"><h2 class="navy">BONUS — fills itself</h2>
      <div class="line"><span>Local HDV result</span><select class="in" data-hdv style="width:auto;min-width:110px"><option${m.hdv === 'PASS' ? ' selected' : ''}>PASS</option><option${m.hdv === 'FAIL' ? ' selected' : ''}>FAIL</option></select><small>Pick PASS or FAIL. FAIL = no bonus this month.</small></div>
      ${line('Bonus group for this store', 'group', 'groupN')}${line('Food pay-out', 'foodPay', 'foodN')}${line('Labor pay-out', 'laborPay', 'laborN')}
      ${line('Food + labor pay-out', 'flPay', 'flN')}${line('Month sales WITHOUT catering', 'noCat', 'noCatN')}${line('Month multiplier', 'mult', 'multN')}
      ${line('Food + labor × multiplier', 'multPay', 'multPayN')}${line('Weekly sales pay-outs (added up)', 'weekPay', 'weekPayN')}${line('Catering pay-out', 'catPay', 'catN')}
      <div class="line"><span>Qualified for a bonus?</span>${o('qual', 'pill')}<small>${o('qualN')}</small></div>
      ${line('Take out: cash short + fines', 'takeOut', 'takeN')}
      <div class="line total"><span>TOTAL SHOP BONUS</span>${o('bonus', '', 'b')}<small>(Multiplier pay + weekly sales + catering) minus take-outs. Never below $0.</small></div>
      ${line('Shop Manager (RGM) share', 'rgm', 'rgmN')}${line('AM / Shift Lead share', 'am', 'amN')}
    </div>
    <div class="row"><button class="btn" data-act="print">Print this page</button></div>`;
  };
  PAINT.month = (M) => {
    const P = {}, R = S.rules;
    const put = (key, arr, tot, f, cls) => { [...arr, tot].forEach((v, i) => { P[`${key}.${i}`] = cls ? [f(v), 'g' + cls(v)] : f(v); }); };
    put('exp', M.expected, M.expectedM, (v) => money(v)); put('diff', M.diff, M.diffM, moneyS, (v) => (isNum(v) ? (v < 0 ? ' bad' : ' good') : ''));
    put('bought', M.bought, M.boughtM, (v) => money(v, true)); put('fpct', M.foodPct, M.foodPctM, pct); put('fgr', M.foodGrade, M.foodGradeM, (v) => v, gradeCls);
    put('sched', M.sched, M.schedM, (v) => hrs(v, true)); put('saved', M.saved, M.savedM, hrsS, (v) => (isNum(v) && v < 0 ? ' bad' : ''));
    put('regPay', M.regPay, M.regPayM, (v) => money2(v, true)); put('otPay', M.otPay, M.otPayM, (v) => money2(v, true)); put('empPay', M.empPay, M.empPayM, (v) => money2(v, true));
    put('payroll', M.payroll, M.payrollM, (v) => money2(v, true)); put('lpct', M.laborPct, M.laborPctM, pct); put('lgr', M.laborGrade, M.laborGradeM, (v) => v, gradeCls);
    put('wpay', M.weekPay, M.weekPayM, (v) => money(v, true));
    P['actual.5'] = money(M.actualM); P['catering.5'] = money(M.cateringM); P['reg.5'] = hrs(M.regM); P['ot.5'] = hrs(M.otM); P['officer.5'] = money2(M.officerM);
    P['taxes.5'] = money2(M.taxesM); P['fees.5'] = money2(M.feesM); P['short.5'] = money2(M.shortM, true); P['fines.5'] = money2(M.finesM, true);
    P.group = M.group ? String(M.group) : '0'; P.groupN = M.group ? `Store ${S.store.num} uses group ${M.group}` : 'Store # not found on BONUS RULES, part A';
    P.foodPay = money(M.foodPay); P.foodN = M.foodGradeM === '' ? "Type this month's sales first" : 'Food grade ' + M.foodGradeM;
    P.laborPay = money(M.laborPay); P.laborN = M.laborGradeM === '' ? "Type this month's sales first" : 'Labor grade ' + M.laborGradeM;
    P.flPay = money(M.flPay); P.flN = 'Food pay-out plus labor pay-out';
    P.noCat = money(M.noCatering); P.noCatN = 'Actual sales minus catering sales. This sets the multiplier.';
    P.mult = M.mult ? M.mult.toFixed(2) + 'x' : '-'; P.multN = M.level ? `Level ${M.level === 1 ? 'base' : M.level} (sales over ${money(M.levelNeeds)} needed for this level)` : '';
    P.multPay = money(M.multPay); P.multPayN = 'Food + labor pay-out times the month multiplier';
    P.weekPay = money(M.weekPayM); P.weekPayN = 'From the “Sales pay-out this week” row';
    P.catPay = money(M.cateringPay); P.catN = `Catering sales × ${pct(R.catering)}`;
    P.qual = [M.qualified ? 'YES' : 'NO', 'pill ' + (M.qualified ? 'good' : 'bad')];
    P.qualN = { nostore: 'Store # not found on BONUS RULES', nosales: "Type this month's sales first", food: 'NO — food cost is too high (grade F)', labor: 'NO — labor is too high (grade F)', hdv: 'NO — HDV failed', yes: 'YES — bonus is earned' }[M.why];
    P.takeOut = money2(M.takeOut); P.takeN = 'Always taken out of the pay-out';
    P.bonus = money2(M.bonus); P.rgm = money2(M.rgm); P.rgmN = `${Math.round(N(R.rgm) * 100)}% of the shop bonus`; P.am = money2(M.am); P.amN = `${Math.round((1 - N(R.rgm)) * 100)}% of the shop bonus`;
    return P;
  };

  VIEW.day = (m) => {
    const days = [0, 1, 2, 3, 4, 5, 6].map((d) => DOW[dateAt(m.start, d).getDay()]);
    const tbl = (title, key, extra) => `<div class="scroll"><table><thead><tr><th class="navy stick l">${title}</th>${days.map((d) => `<th>${d}</th>`).join('')}</tr></thead><tbody>
      ${[0, 1, 2, 3, 4].map((w) => `<tr><td class="lab stick">Week ${w + 1}</td>${days.map((_, d) => o(`${key}.${w}.${d}`, '', 'td')).join('')}</tr>`).join('')}${extra || ''}</tbody></table></div>`;
    return `<p class="printhead">${esc(S.store.name || 'Shop')}</p><h1>DAY CHECK — which day is the labor problem?</h1><p class="sub">Filled from your WEEK pages. Red = planned labor % is over your goal.</p>
    ${o('msg', 'msg', 'div')}
    ${tbl('LABOR % PLANNED, BY DAY', 'lab', `<tr><td class="lab stick">Weeks over</td>${days.map((_, d) => o('over.' + d, 'g', 'td')).join('')}</tr><tr><td class="lab stick">Average %</td>${days.map((_, d) => o('avg.' + d, 'g', 'td')).join('')}</tr>`)}
    ${tbl('HOURS ON THE SCHEDULE', 'hrs')}${tbl('EXPECTED SALES', 'exp')}
    <div class="row"><button class="btn" data-act="print">Print this page</button></div>`;
  };
  PAINT.day = (M) => {
    const m = cur(), D = C.dayCheck(S.store, M), P = {}, goal = N(S.store.goal);
    P.msg = !D.any ? 'Type expected sales on the WEEK pages (and pay per hour on START HERE) to see the problem day.'
      : D.worstDay < 0 ? ['No problem day. Every planned day is at or under goal.', 'msg good']
        : [`Most frequent problem day: ${DOWL[dateAt(m.start, D.worstDay).getDay()]} — over goal in ${D.max} of the weeks.`, 'msg bad'];
    M.wk.forEach((x, w) => { for (let d = 0; d < 7; d++) { P[`lab.${w}.${d}`] = [pct(x.labor[d]), isNum(x.labor[d]) && x.labor[d] > goal ? 'bad' : '']; P[`hrs.${w}.${d}`] = hrs(x.dayHours[d], true); P[`exp.${w}.${d}`] = money(x.expDay[d]); } });
    D.over.forEach((v, d) => { P['over.' + d] = [String(v), 'g' + (v > 0 && v === D.max ? ' bad' : '')]; P['avg.' + d] = pct(D.avg[d]); });
    return P;
  };

  VIEW.rules = () => {
    const R = S.rules, dis = { dis: !rulesOpen };
    const cell = (k, t, v, label) => `<td class="pad0">${inp(k, t, v, { ...dis, label })}</td>`;
    return `<h1>BONUS RULES — change numbers here and everything updates</h1><p class="sub">The bonus is worked out every month and paid every quarter.</p>
    <div class="row">${rulesOpen ? `<button class="btn pri" data-act="lockRules">Done — lock the rules</button><button class="btn danger" data-act="resetRules">Put the original rules back</button>`
      : `<button class="btn" data-act="openRules">Change the rules</button><span class="note" style="align-self:center;margin:0">The rules are locked so nothing changes by accident.</span>`}</div>
    <div class="card"><h2 class="navy">A) STORE GROUPS</h2><div class="scroll" style="margin:0 0 8px"><table><thead><tr><th class="l">Store #</th><th>Group # (1–4)</th>${rulesOpen ? '<th></th>' : ''}</tr></thead><tbody>
      ${R.stores.map((s, i) => `<tr>${cell(`rules.stores.${i}.num`, 'text', s.num, 'Store number')}${cell(`rules.stores.${i}.group`, 'num', s.group, 'Group')}${rulesOpen ? `<td class="c"><button type="button" class="x" data-delstore="${i}" aria-label="Remove this store">×</button></td>` : ''}</tr>`).join('')}
      </tbody></table></div>${rulesOpen ? '<button class="btn" data-act="addStore">+ Add a store</button>' : ''}</div>
    <div class="card"><h2 class="navy">B) LETTER GRADES</h2><div class="scroll" style="margin:0"><table><thead><tr><th>Grade</th><th>FOOD cost % at or under</th><th>LABOR % at or under</th></tr></thead><tbody>
      ${['A', 'B', 'C'].map((g, i) => `<tr><td class="c g"><b>${g}</b></td>${cell(`rules.food.${i}`, 'pct', R.food[i], 'Food percent for grade ' + g)}${cell(`rules.labor.${i}`, 'pct', R.labor[i], 'Labor percent for grade ' + g)}</tr>`).join('')}
      <tr><td class="c g"><b>F</b></td><td class="g l" colspan="2">Over C = F: $0 and NO bonus</td></tr></tbody></table></div></div>
    <div class="card"><h2 class="navy">C) OTHER NUMBERS</h2>
      <div class="field"><label>Catering pay-out (% of catering sales)</label>${inp('rules.catering', 'pct', R.catering, { ...dis, label: 'Catering pay-out percent' })}</div>
      <div class="field"><label>Manager (RGM) share of the shop bonus (%)</label>${inp('rules.rgm', 'pct', R.rgm, { ...dis, label: 'Manager share percent' })}<small>AM / Shift Lead share is the rest: ${o('amShare')}</small></div>
      <div class="field"><label>Month multiplier — base</label>${inp('rules.mult.0', 'num', R.mult[0], { ...dis, label: 'Multiplier base' })}</div>
      <div class="field"><label>Month multiplier — level 2</label>${inp('rules.mult.1', 'num', R.mult[1], { ...dis, label: 'Multiplier level 2' })}</div>
      <div class="field"><label>Month multiplier — level 3</label>${inp('rules.mult.2', 'num', R.mult[2], { ...dis, label: 'Multiplier level 3' })}</div>
      <div class="field"><label>Weeks used to set the month level</label>${inp('rules.weeksForLevel', 'num', R.weeksForLevel, { ...dis, label: 'Weeks used for the month level' })}</div></div>
    <div class="card"><h2 class="navy">PAY BY GROUP — weekly sales pay-out, month multiplier levels, pay for each grade</h2><div class="scroll" style="margin:0 0 8px"><table>
      <thead><tr><th class="navy stick" rowspan="2">Group #</th><th colspan="8">WEEKLY SALES PAY-OUT (a week's sales decide the $)</th><th colspan="2">MONTH MULTIPLIER</th><th colspan="3">PAY FOR A GRADE (food, and labor each)</th></tr>
      <tr><th>Under this<br>= $0</th><th>Step 1:<br>up to $</th><th>Step 2:<br>up to $</th><th>Step 3:<br>up to $</th><th>Step 1<br>pays $</th><th>Step 2<br>pays $</th><th>Step 3<br>pays $</th><th>Above step 3<br>pays $</th>
        <th>Month sales over $<br>= level 2</th><th>Month sales over $<br>= level 3</th><th>Grade A<br>pays $</th><th>Grade B<br>pays $</th><th>Grade C<br>pays $</th></tr></thead><tbody>
      ${R.groups.map((g, i) => `<tr><td class="c g stick"><b>${i + 1}</b></td>${['under', 's1', 's2', 's3', 'p1', 'p2', 'p3', 'p4'].map((f) => cell(`rules.groups.${i}.${f}`, 'num', g[f], `Group ${i + 1} ${f}`)).join('')}
        ${o(`l2.${i}`, 'g', 'td')}${o(`l3.${i}`, 'g', 'td')}${i < 3 ? ['a', 'b', 'c'].map((f) => cell(`rules.groups.${i}.${f}`, 'num', g[f], `Group ${i + 1} grade ${f}`)).join('') : o('g4.a', 'g', 'td') + o('g4.b', 'g', 'td') + o('g4.c', 'g', 'td')}</tr>`).join('')}
      </tbody></table></div><p class="note">Group 4 uses group 3's month levels and grade pay. Month levels = (step 1 or step 2) × the weeks above.</p></div>
    <div class="card"><h2>THE RULES IN WORDS</h2><ol class="how" style="list-style:disc">
      <li>Bonus is worked out each month. The monthly amounts are added up and paid out every quarter.</li>
      <li>Monthly bonus = (food pay + labor pay) × month multiplier + weekly sales pay-outs + catering pay-out − cash short − fines.</li>
      <li>A food grade of F or a labor grade of F means NO bonus that month. A FAIL on the local HDV also means no bonus.</li>
      <li>RGM, AGM and Shift Lead must be in their position for the whole quarter to be paid.</li>
      <li>Shop Manager (RGM) gets the RGM share of the shop bonus. AM / Shift Lead get the rest. With no AM, that part is split equally among all Shift Leads.</li>
      <li>Any cash short for the quarter, and any fines (labor law, fire marshal, health dept), are taken out of the pay-out.</li>
      <li>Bonus pay-out is subject to change any time.</li></ol></div>`;
  };
  PAINT.rules = () => {
    const R = S.rules, P = { amShare: `${+((1 - N(R.rgm)) * 100).toFixed(2)}%` };
    for (let g = 1; g <= 4; g++) { const G = C.groupRow(R, g); P[`l2.${g - 1}`] = G.level2 ? money(G.level2) : ''; P[`l3.${g - 1}`] = G.level3 ? money(G.level3) : ''; if (g === 4) { P['g4.a'] = G.a ? money(G.a) : ''; P['g4.b'] = G.b ? money(G.b) : ''; P['g4.c'] = G.c ? money(G.c) : ''; } }
    return P;
  };

  // ---------- drawing ----------
  const main = $('#main');
  function paint() {
    const M = C.month(S.store, S.rules, cur()), P = PAINT[tab](M);
    main.querySelectorAll('[data-o]').forEach((el) => { const v = P[el.dataset.o]; const [t, c] = Array.isArray(v) ? v : [v, null]; el.textContent = t ?? ''; el.className = c === null ? el.dataset.b : c; });
    main.querySelectorAll('[data-oc]').forEach((el) => { el.className = P[el.dataset.oc] || el.dataset.b; });
  }
  function header() {
    $('#hStore').textContent = S.store.name.trim() || 'Shop Schedule & Bonus';
    $('#hSub').textContent = S.store.num ? `Store # ${S.store.num} · Schedule · Food cost · Bonus` : 'Schedule · Food cost · Bonus';
    $('#monthBtn').textContent = md(dateAt(cur().start, 0)) + ' – ' + md(dateAt(cur().start, 34)) + ' ▾';
  }
  function render(keepScroll) {
    const y = scrollY, sx = $('.scroll', main) ? $('.scroll', main).scrollLeft : 0;
    header();
    $('#tabs').innerHTML = TABS.map(([id, label]) => `<button type="button" data-tab="${id}" class="${id === tab ? 'on' : ''}">${label}</button>`).join('');
    main.innerHTML = VIEW[tab](cur());
    paint();
    if (keepScroll) { scrollTo(0, y); if ($('.scroll', main)) $('.scroll', main).scrollLeft = sx; } else { scrollTo(0, 0); const b = $('#tabs .on'); if (b) b.scrollIntoView({ inline: 'center', block: 'nearest' }); }
  }

  // ---------- typing ----------
  main.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.k && el.dataset.t !== 'date') { const [obj, key] = target(el.dataset.k); obj[key] = readInput(el); save(); if (el.dataset.k === 'store.name') header(); paint(); }
  });
  main.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.k && el.dataset.t === 'date') { if (!/^\d{4}-\d\d-\d\d$/.test(el.value)) { el.value = cur().start; return; } cur().start = el.value; save(); render(true); }
    else if (el.dataset.minor !== undefined) { cur().people[+el.dataset.minor].minor = el.checked; save(); render(true); }
    else if (el.dataset.hdv !== undefined) { cur().hdv = el.value; save(); paint(); }
  });
  // tidy a typed number when leaving the box (12.50 -> 12.5 stays as typed; "abc" -> empty)
  main.addEventListener('focusout', (e) => { const el = e.target; if (el.dataset && el.dataset.k && el.dataset.t !== 'text' && el.dataset.t !== 'date' && readInput(el) === '' && el.value !== '') el.value = ''; });
  main.addEventListener('focusin', (e) => { const el = e.target; if (el.dataset && el.dataset.k && el.dataset.t !== 'text' && el.dataset.t !== 'date' && el.select) setTimeout(() => { try { el.select(); } catch (x) { /* ignore */ } }, 0); });

  // ---------- taps ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const m = cur(), w = /^w\d$/.test(tab) ? +tab[1] : -1;
    if (b.dataset.tab) { tab = b.dataset.tab; return render(); }
    if (b.id === 'monthBtn') return monthSheet();
    if (b.id === 'menuBtn') return menuSheet();
    if (b.dataset.cell) { const [i, d] = b.dataset.cell.split(',').map(Number); return shiftSheet(w, i, d); }
    if (b.dataset.delperson !== undefined) { const i = +b.dataset.delperson, p = m.people[i]; const has = p.name.trim() || p.w.some((wk) => wk.some((s) => isNum(s[0]) || isNum(s[1])));
      if (has && !confirm(`Remove ${p.name.trim() || 'this person'} from this month? Their times in all 5 weeks are removed too.`)) return; m.people.splice(i, 1); if (!m.people.length) m.people.push(C.newPerson()); save(); return render(true); }
    if (b.dataset.delvendor !== undefined) { const i = +b.dataset.delvendor, v = m.vendors[i]; if (v.spent.some((x) => N(x)) && !confirm(`Remove ${v.name || 'this vendor'}? What you typed as spent is removed too.`)) return; m.vendors.splice(i, 1); save(); return render(true); }
    if (b.dataset.delstore !== undefined) { S.rules.stores.splice(+b.dataset.delstore, 1); save(); return render(true); }
    const act = b.dataset.act; if (!act) return;
    if (act === 'addPerson') { m.people.push(C.newPerson()); save(); render(true); const ins = main.querySelectorAll('input.name'); if (ins.length) ins[ins.length - 1].focus(); return; }
    if (act === 'copyWeek') { if (!confirm(`Copy the WEEK ${w} schedule into WEEK ${w + 1}? This replaces the times already in WEEK ${w + 1}.`)) return; m.people.forEach((p) => { p.w[w] = p.w[w - 1].map((s) => [s[0], s[1]]); }); save(); render(true); return toast('Copied. Change what is different this week.'); }
    if (act === 'clearWeek') { if (!confirm(`Remove all IN / OUT times from WEEK ${w + 1}? Names stay.`)) return; m.people.forEach((p) => { p.w[w] = p.w[w].map(() => [null, null]); }); save(); return render(true); }
    if (act === 'addVendor') { m.vendors.push({ name: '', goal: 0, spent: ['', '', '', '', ''] }); save(); return render(true); }
    if (act === 'print') return doPrint();
    if (act === 'openRules') { if (!confirm('Change the bonus rules? Every month in the app uses these numbers.')) return; rulesOpen = true; return render(true); }
    if (act === 'lockRules') { rulesOpen = false; return render(true); }
    if (act === 'resetRules') { if (!confirm('Put the original bonus rules back? Your changes to the rules are removed.')) return; S.rules = C.defaultRules(); save(); return render(true); }
    if (act === 'addStore') { S.rules.stores.push({ num: '', group: 1 }); save(); return render(true); }
    if (act === 'close') return closeSheet();
    if (act === 'saveShift' || act === 'dayOff') { const { sw, si, sd } = b.closest('[data-sw]').dataset; const p = m.people[+si];
      const v = act === 'dayOff' ? [null, null] : [fromHhmm($('#tIn').value), fromHhmm($('#tOut').value)];
      const days = [+sd, ...(act === 'dayOff' ? [] : [...document.querySelectorAll('#sheetCard [data-also]:checked')].map((c) => +c.dataset.also))];
      days.forEach((d) => { p.w[+sw][d] = [v[0], v[1]]; }); save(); closeSheet(); return render(true); }
    if (act === 'pickMonth') { S.cur = b.dataset.id; save(); closeSheet(); return render(); }
    if (act === 'newMonth') return newMonthSheet();
    if (act === 'makeMonth') { const d = $('#nmDate').value; if (!/^\d{4}-\d\d-\d\d$/.test(d)) return toast('Pick the first day of week 1.');
      const nm = C.newMonth(d, m); if ($('#nmCopy').checked) nm.people.forEach((p, i) => { const from = m.people.filter((x) => x.name.trim())[i]; if (from) p.w = from.w.map((wk) => wk.map((s) => [s[0], s[1]])); });
      S.months.push(nm); S.months.sort((a, c) => (a.start < c.start ? -1 : 1)); S.cur = nm.id; save(); closeSheet(); tab = 'w0'; render(); return toast('New month started.'); }
    if (act === 'delMonth') { if (S.months.length < 2) return; if (!confirm(`Delete the month ${monthLabel(m)} with everything typed in it? This cannot be undone.`)) return;
      S.months = S.months.filter((x) => x.id !== m.id); S.cur = S.months[S.months.length - 1].id; save(); closeSheet(); return render(); }
    if (act === 'backup') { closeSheet(); return doBackup(); }
    if (act === 'restore') { closeSheet(); return doRestore(); }
    if (act === 'menuPrint') { closeSheet(); return doPrint(); }
  });

  // A plain list of times every 15 minutes (like the workbook's drop-down). The phone's own clock picker is not used:
  // on some Android phones it showed no button to confirm the time.
  function timeSelect(id, mins) {
    const list = []; for (let t = 5 * 60; t < 29 * 60; t += 15) list.push(t % 1440);      // 5:00 AM ... 4:45 AM
    if (isNum(mins) && !list.includes(mins)) list.push(mins);
    return `<select class="in" id="${id}"><option value="">– pick –</option>${list.map((t) => `<option value="${hhmm(t)}"${t === mins ? ' selected' : ''}>${time(t)}</option>`).join('')}</select>`;
  }
  function shiftSheet(w, i, d) {
    const m = cur(), p = m.people[i], s = p.w[w][d], day = dateAt(m.start, w * 7 + d);
    sheet(`<div data-sw="${w}" data-si="${i}" data-sd="${d}"><h3>${esc(p.name.trim() || 'Person ' + (i + 1))}</h3><p>${DOWL[day.getDay()]}, ${md(day)} · WEEK ${w + 1}</p>
      <div class="two"><label>IN${timeSelect('tIn', s[0])}</label><label>OUT${timeSelect('tOut', s[1])}</label></div>
      <p style="margin-bottom:6px">Use the same times on these days too:</p>
      <div class="chips">${[0, 1, 2, 3, 4, 5, 6].filter((x) => x !== d).map((x) => `<label><input type="checkbox" data-also="${x}">${DOW[dateAt(m.start, w * 7 + x).getDay()]}</label>`).join('')}</div>
      <div class="row" style="margin:0"><button class="btn save" data-act="saveShift">Save</button><button class="btn" data-act="dayOff">Day off</button><button class="btn" data-act="close">Cancel</button></div></div>`);
  }
  function monthSheet() {
    sheet(`<h3>Months</h3><p>Each month is 5 weeks from its first day.</p><div class="menu">
      ${S.months.map((x) => `<button data-act="pickMonth" data-id="${x.id}">${x.id === S.cur ? '● ' : ''}${esc(monthLabel(x))}</button>`).join('')}
      <button data-act="newMonth"><b>+ Start a new month</b><small>Names and vendors come along; numbers start empty.</small></button></div>
      <div class="row" style="margin:12px 0 0"><button class="btn" data-act="close">Close</button></div>`);
  }
  function newMonthSheet() {
    const m = cur();
    sheet(`<h3>Start a new month</h3><p>Week 1 starts on:</p><input class="in" id="nmDate" type="date" value="${iso(dateAt(m.start, 35))}">
      <label style="display:flex;gap:10px;align-items:center;margin:14px 0"><input type="checkbox" class="chk" id="nmCopy"> Also copy this month's schedule (IN / OUT times)</label>
      <div class="row" style="margin:0"><button class="btn save" data-act="makeMonth">Start the month</button><button class="btn" data-act="close">Cancel</button></div>`);
  }
  function menuSheet() {
    sheet(`<h3>More</h3><div class="menu">
      <button data-act="menuPrint">Print this page<small>Or save it as a PDF to send to the team.</small></button>
      <button data-act="newMonth">Start a new month</button>
      <button data-act="backup">Save a backup<small>One file with everything in the app. Keep it somewhere safe.</small></button>
      <button data-act="restore">Restore a backup<small>Replaces what is in the app with a backup file.</small></button>
      ${S.months.length > 1 ? `<button data-act="delMonth" style="color:var(--badink)">Delete this month (${esc(monthLabel(cur()))})</button>` : ''}
      </div><p class="note">Shop Schedule &amp; Bonus ${esc(Native && Native.version ? Native.version() : 'web')} · Everything stays on this device.</p>
      <div class="row" style="margin:12px 0 0"><button class="btn" data-act="close">Close</button></div>`);
  }

  // ---------- print, backup, restore ----------
  function doPrint() {
    flush();
    const title = `${S.store.name.trim() || 'Shop'} - ${TABS.find((t) => t[0] === tab)[1]}`;
    if (Native && Native.print) Native.print(title, tab !== 'start' && tab !== 'rules'); else window.print();
  }
  function doBackup() {
    flush();
    const name = `shop-bonus-backup-${iso(new Date())}.json`, text = JSON.stringify(S);
    if (Native && Native.backup) return Native.backup(text, name);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function restoreText(text) {
    let s = null; try { s = tidy(JSON.parse(text)); } catch (e) { s = null; }
    if (!s || s.v !== 1) return toast('That file is not a backup from this app.');
    if (!confirm('Replace everything in the app with this backup?')) return;
    S = s; flush(); tab = 'start'; render(); toast('Backup restored.');
  }
  function doRestore() {
    if (Native && Native.restore) return Native.restore();
    const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json';
    f.onchange = () => { const file = f.files[0]; if (file) file.text().then(restoreText); }; f.click();
  }
  window.ShopApp = { restored: restoreText, toast, back: () => { if (!$('#sheet').classList.contains('hidden')) { closeSheet(); return true; } if (tab !== 'start') { tab = 'start'; render(); return true; } return false; } };

  render();
})();
