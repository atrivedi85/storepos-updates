/* Ledger Desk: read a SCANNED bank or credit card statement (a PDF whose pages are only pictures).
   Each page is drawn to a picture in this browser (pdf.js) and sent, one page at a time, to the owner's AI PC
   (/api/ai/statement-page, picture-reading model). The AI only COPIES what is printed. Everything after that is plain
   arithmetic done here, like a bookkeeper would: pages are merged, several months in one PDF are split into separate
   statements, and every statement is checked (deposits and withdrawals against the statement's own summary,
   beginning + net = ending, the daily balance chain). Rows that are probably misread are marked.
   The first half of this file is pure logic (no screen needed, tested in ledger/test/scanstmt.test.mjs). */
(function (root) {
  'use strict';
  const r2 = n => Math.round(n * 100) / 100;
  const cents = v => Math.round((Number(v) || 0) * 100);
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const pad = n => String(n).padStart(2, '0');
  const isoOf = (y, m, d) => y + '-' + pad(m) + '-' + pad(d);
  const fmt = n => (n < 0 ? '-' : '') + '$' + Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');
  const fmtC = c => fmt(c / 100);
  const dayNum = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;

  // ---------- reading what the AI copied ----------
  // money text → number. keepSign: balances can be negative ("-12.00", "(12.00)", "12.00-", "12.00 OD"); totals are always positive.
  function num(v, keepSign) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? r2(keepSign ? v : Math.abs(v)) : null;
    const s = String(v).trim(); if (!s || /^(n\/?a|none|-+)$/i.test(s)) return null;
    const digits = s.replace(/[^\d.]/g, ''); if (!/\d/.test(digits)) return null;
    const x = Number(digits); if (!isFinite(x)) return null;
    const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-\s*$/.test(s) || /\b(OD|DR)\s*$/i.test(s);
    return r2(keepSign && neg ? -x : x);
  }
  const cnt = v => { const n = num(v); return n == null ? null : Math.round(n); };
  // date text → { y, m, d } (y or d may be 0 when not printed); null when it isn't a date
  function parseDate(s) {
    if (s == null) return null; s = String(s).trim(); if (!s) return null;
    let m, y = 0, mo = 0, d = 0;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = /^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?$/.exec(s))) { mo = +m[1]; d = +m[2]; y = m[3] ? +(m[3].length === 2 ? '20' + m[3] : m[3]) : 0; }
    else if ((m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/.exec(s)) && MON[m[1].toLowerCase().slice(0, 3)]) { mo = MON[m[1].toLowerCase().slice(0, 3)]; d = +m[2]; y = m[3] ? +m[3] : 0; }
    else if ((m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?(?:,?\s+(\d{4}))?$/.exec(s)) && MON[m[2].toLowerCase().slice(0, 3)]) { mo = MON[m[2].toLowerCase().slice(0, 3)]; d = +m[1]; y = m[3] ? +m[3] : 0; }
    else if ((m = /^([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s)) && MON[m[1].toLowerCase().slice(0, 3)]) { mo = MON[m[1].toLowerCase().slice(0, 3)]; y = +m[2]; d = 0; }
    else return null;
    if (!(mo >= 1 && mo <= 12) || d < 0 || d > 31 || (y && (y < 1990 || y > 2100))) return null;
    return { y, m: mo, d };
  }
  const full = x => x && x.y && x.d ? isoOf(x.y, x.m, x.d) : '';
  const TYPES = ['deposit', 'withdrawal', 'check', 'fee'];
  const clipS = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);

  // One page as the AI PC sent it → a clean page. Never throws.
  function normalizePage(raw, page) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const sm = raw.summary && typeof raw.summary === 'object' ? raw.summary : {};
    const summary = { depositCount: cnt(sm.depositCount), depositTotal: num(sm.depositTotal), debitCount: cnt(sm.debitCount), debitTotal: num(sm.debitTotal), checkCount: cnt(sm.checkCount), checkTotal: num(sm.checkTotal), feeCount: cnt(sm.feeCount), feeTotal: num(sm.feeTotal) };
    const rows = (Array.isArray(raw.rows) ? raw.rows : []).map(r => {
      if (!r || typeof r !== 'object') return null;
      let a = Number(String(r.amount == null ? '' : r.amount).replace(/[^\d.\-]/g, '')); if (!isFinite(a)) a = 0;
      let type = TYPES.includes(r.type) ? r.type : '';
      const chk = String(r.checkNumber == null ? '' : r.checkNumber).replace(/\D/g, '').slice(0, 9);
      if (!type) type = a < 0 ? 'withdrawal' : chk ? 'check' : 'deposit';
      return { date: parseDate(r.date), dateText: clipS(r.date, 20), desc: clipS(r.description, 120), amount: Math.abs(r2(a)), type, checkNum: chk, unsure: !!r.unsure };
    }).filter(Boolean);
    const daily = (Array.isArray(raw.dailyBalances) ? raw.dailyBalances : []).map(x => x && { date: parseDate(x.date), bal: num(x.balance, true) }).filter(x => x && x.date && x.bal != null);
    const kindWord = String(raw.accountKind || '');
    const last4 = String(raw.accountLast4 || '').replace(/\D/g, '').slice(-4);
    return { page, type: ['summary', 'transactions', 'checks_list', 'daily_balances', 'check_images', 'other'].includes(raw.pageType) ? raw.pageType : 'other',
      bank: clipS(raw.bankName, 40), kind: /credit/i.test(kindWord) ? 'credit' : /check|sav|bank/i.test(kindWord) ? 'bank' : '', last4: last4.length === 4 ? last4 : '',
      start: parseDate(raw.periodStart), end: parseDate(raw.periodEnd), begin: num(raw.beginningBalance, true), endBal: num(raw.endingBalance, true), summary, rows, daily };
  }

  // ---------- merging pages, splitting statements ----------
  const mostCommon = a => { const c = {}; a.filter(Boolean).forEach(x => c[x] = (c[x] || 0) + 1); return Object.keys(c).sort((x, y) => c[y] - c[x])[0] || ''; };
  const pageKey = p => full(p.end) || '';
  // Several statements in one PDF: a page starts a new statement when its period ends 20+ days from the current one (a re-read digit
  // on one page doesn't split), or it is a summary page of a different account.
  function groupPages(pages) {
    const groups = []; let cur = null;
    pages.forEach(p => {
      const key = pageKey(p); let split = false, why = '';
      if (cur) {
        const farKey = key && cur.key && Math.abs(dayNum(key) - dayNum(cur.key)) >= 20;
        const otherAcct = p.last4 && cur.last4s.length && !cur.last4s.includes(p.last4) && (p.type === 'summary' || farKey);
        if (farKey) { split = true; why = 'period'; }
        else if (otherAcct) { split = true; why = 'account'; }
        else if (!key && p.type === 'summary' && p.begin != null && cur.begin != null && cur.pages.some(q => q.rows.length) && p.begin !== cur.begin) { split = true; why = 'balance'; }
      }
      if (!cur || split) { cur = { pages: [], key: '', last4s: [], begin: null }; groups.push(cur); }
      cur.pages.push(p);
      if (key && !cur.key) cur.key = key;
      if (p.last4 && !cur.last4s.includes(p.last4)) cur.last4s.push(p.last4);
      if (p.begin != null && cur.begin == null) cur.begin = p.begin;
    });
    return groups;
  }
  // A printed date → ISO date, using the statement period for the year.
  function resolveDate(dt, ref) {
    if (!dt || !dt.d) return '';
    let y = dt.y;
    if (!y) { y = ref.y; if (dt.m > ref.m) y--; }
    return isoOf(y, dt.m, dt.d);
  }
  function buildStatement(g, opts) {
    const pages = g.pages, today = opts.today || new Date().toISOString().slice(0, 10);
    const periodEnd = mostCommon(pages.map(p => full(p.end))), periodStart = mostCommon(pages.map(p => full(p.start)));
    const ref = periodEnd ? { y: +periodEnd.slice(0, 4), m: +periodEnd.slice(5, 7) }
      : periodStart ? (() => { const d = new Date(Date.UTC(+periodStart.slice(0, 4), +periodStart.slice(5, 7), 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 }; })()
      : { y: +today.slice(0, 4), m: +today.slice(5, 7) };
    const warn = [];
    const rows = [];
    pages.forEach(p => p.rows.forEach(r => {
      const date = resolveDate(r.date, ref);
      rows.push({ date, payee: r.type === 'check' && r.checkNum && !r.desc ? 'CHECK ' + r.checkNum : r.desc, memo: '', amount: (r.type === 'deposit' ? 1 : -1) * r.amount, checkNum: r.checkNum, unsure: r.unsure, page: p.page, dateText: r.dateText });
    }));
    // balances: first beginning, last ending; warn when pages disagree
    const begins = pages.map(p => p.begin).filter(x => x != null), ends2 = pages.map(p => p.endBal).filter(x => x != null);
    if (new Set(begins).size > 1) warn.push('Different beginning balances were read on different pages (' + [...new Set(begins)].map(fmt).join(', ') + '). Check the first page.');
    if (new Set(ends2).size > 1) warn.push('Different ending balances were read on different pages (' + [...new Set(ends2)].map(fmt).join(', ') + '). Check the summary page.');
    const summary = {}; ['depositCount', 'depositTotal', 'debitCount', 'debitTotal', 'checkCount', 'checkTotal', 'feeCount', 'feeTotal'].forEach(k => { const v = pages.map(p => p.summary[k]).find(x => x != null); summary[k] = v == null ? null : v; });
    const dmap = {}; pages.forEach(p => p.daily.forEach(x => { const d = resolveDate(x.date, ref); if (d) dmap[d] = x.bal; }));
    const kind = mostCommon(pages.map(p => p.kind)) || 'bank';
    const unread = pages.filter(p => p.failed).map(p => p.page);
    return { kind, last4: mostCommon(pages.map(p => p.last4)), bank: mostCommon(pages.map(p => p.bank)), periodStart, periodEnd, begin: begins.length ? begins[0] : null, end: ends2.length ? ends2[ends2.length - 1] : null, summary,
      daily: Object.keys(dmap).sort().map(d => ({ date: d, bal: dmap[d] })), rows, pages: pages.map(p => p.page), checkPages: pages.filter(p => p.type === 'check_images').map(p => p.page), warn, unread };
  }
  function build(pages, opts) {
    opts = opts || {};
    const good = pages.filter(p => !p.failed);
    const sts = groupPages(good).map(g => buildStatement(g, opts));
    sts.forEach(s => {
      if (!s.periodEnd && s.rows.length) { const ds = s.rows.map(r => r.date).filter(Boolean).sort(); if (ds.length && dayNum(ds[ds.length - 1]) - dayNum(ds[0]) > 40) s.warn.push('This statement\'s dates (' + ds[0] + ' to ' + ds[ds.length - 1] + ') cover more than a month and no statement period could be read. It may be several statements in one PDF; check the dates.'); }
    });
    return sts;
  }

  // ---------- the bookkeeper's checks ----------
  // m = { kind:'bank'|'credit', begin, end, summary, daily:[{date,bal}], periodStart, periodEnd, rows:[{date, payee, amount(+ in / - out), checkNum, unsure}] }
  // returns { level:'pass'|'warn'|'fail'|'unverified', checks:[{key,label,state:'pass'|'fail'|'warn'|'skip',detail}], hints:[], suspects:{rowIndex:{why:[], fix}} }
  function validate(m) {
    const rows = m.rows || [], kind = m.kind === 'credit' ? 'credit' : 'bank', S = m.summary || {};
    const checks = [], hints = [], sus = {};
    const mark = (i, why, fix) => { const e = sus[i] || (sus[i] = { why: [], fix: null }); if (!e.why.includes(why)) e.why.push(why); if (fix && !e.fix) e.fix = fix; };
    const amt = i => cents(rows[i].amount);
    const ins = [], outs = [];
    rows.forEach((r, i) => { const a = amt(i); if (a > 0) ins.push(i); else if (a < 0) outs.push(i); });
    const sumC = idx => idx.reduce((s, i) => s + amt(i), 0);
    const inC = sumC(ins), outC = -sumC(outs), netC = inC - outC;
    const rowDate = i => rows[i].date || '';
    // explain a gap: "these rows would need to change the net by `need` cents"
    function diagnose(idxs, need, where) {
      if (!need) return;
      const cand = [];
      idxs.forEach(i => {
        const a = amt(i); if (!a) return;
        if (a === -need) mark(i, 'Taking this row out would make the total match. It may be read twice, or belong to another statement.');
        else if (need % 2 === 0 && a === -need / 2) mark(i, 'Maybe this is a ' + (a > 0 ? 'withdrawal' : 'deposit') + ', not a ' + (a > 0 ? 'deposit' : 'withdrawal') + '.', { amount: -a / 100 });
        const s = a > 0 ? 1 : -1, abs = Math.abs(a), str = String(abs).padStart(3, '0'), seen = new Set();
        const tryNew = nv => { if (nv > 0 && nv !== abs && !seen.has(nv) && (nv - abs) * s === need) { seen.add(nv); cand.push({ i, amount: s * nv / 100 }); } };
        for (let k = 0; k < str.length; k++) { for (let dgt = 0; dgt <= 9; dgt++) { if (String(dgt) === str[k]) continue; tryNew(Number(str.slice(0, k) + dgt + str.slice(k + 1))); } }
        for (let k = 0; k + 1 < str.length; k++) if (str[k] !== str[k + 1]) tryNew(Number(str.slice(0, k) + str[k + 1] + str[k] + str.slice(k + 2)));
      });
      if (cand.length && cand.length <= 5) cand.forEach(c => mark(c.i, 'Maybe ' + fmt(c.amount) + ': a digit may be misread.', { amount: c.amount }));
      hints.push((where ? where + ': ' : '') + 'the rows read leave the balance ' + fmtC(Math.abs(need)) + (need > 0 ? ' lower' : ' higher') + ' than the statement. A ' + (need > 0 ? 'deposit' : 'withdrawal') + ' of that amount may be missing, a row may be read twice, or one amount is off by that much.');
    }

    // 1. beginning + net = ending
    const hasBal = m.begin != null && m.end != null;
    let needNet = null, balanceGap = 0, dailyLocalized = false;
    if (hasBal) {
      needNet = kind === 'credit' ? cents(m.begin) - cents(m.end) : cents(m.end) - cents(m.begin);
      const D = needNet - netC;
      checks.push({ key: 'balance', sev: 'fail', state: D === 0 ? 'pass' : 'fail', label: 'Beginning balance + deposits - withdrawals = ending balance',
        detail: D === 0 ? fmt(m.begin) + ' ' + (kind === 'credit' ? '-' : '+') + ' ' + fmtC(netC) + ' net = ' + fmt(m.end) : 'The statement goes from ' + fmt(m.begin) + ' to ' + fmt(m.end) + ', but the rows read add up to ' + fmtC(netC) + ' net. Off by ' + fmtC(Math.abs(D)) + '.' });
      balanceGap = D;
    } else checks.push({ key: 'balance', sev: 'fail', state: 'skip', label: 'Beginning balance + deposits - withdrawals = ending balance', detail: 'The ' + (m.begin == null ? 'beginning' : 'ending') + ' balance could not be read.' });

    // 2. the statement's own summary
    const outLines = [['debitTotal', 'debitCount'], ['checkTotal', 'checkCount'], ['feeTotal', 'feeCount']].filter(([t]) => S[t] != null);
    const expOut = outLines.reduce((s, [t]) => s + cents(S[t]), 0);
    let depOk = null, outOk = null;
    if (S.depositTotal != null) {
      const Dd = cents(S.depositTotal) - inC; depOk = Dd === 0;
      checks.push({ key: 'deposits', sev: 'fail', state: depOk ? 'pass' : 'fail', label: 'Deposits add up to the statement summary', detail: depOk ? ins.length + ' deposits = ' + fmt(S.depositTotal) : 'Summary says ' + fmt(S.depositTotal) + ' in; the ' + ins.length + ' deposits read add up to ' + fmtC(inC) + '.' });
      if (!depOk) diagnose(ins, Dd, 'Deposits');
    } else checks.push({ key: 'deposits', sev: 'fail', state: 'skip', label: 'Deposits add up to the statement summary', detail: 'No deposit total found on the summary.' });
    if (outLines.length) {
      const Do = expOut - outC; outOk = Do === 0;
      checks.push({ key: 'withdrawals', sev: 'fail', state: outOk ? 'pass' : 'fail', label: 'Withdrawals add up to the statement summary', detail: outOk ? outs.length + ' withdrawals = ' + fmtC(expOut) : 'Summary says ' + fmtC(expOut) + ' out; the ' + outs.length + ' withdrawals read add up to ' + fmtC(outC) + '.' });
      if (!outOk) diagnose(outs, -Do, 'Withdrawals');
    } else checks.push({ key: 'withdrawals', sev: 'fail', state: 'skip', label: 'Withdrawals add up to the statement summary', detail: 'No withdrawal total found on the summary.' });
    {
      const bits = [];
      if (S.depositCount != null && S.depositCount !== ins.length) bits.push('the summary counts ' + S.depositCount + ' deposits, ' + ins.length + ' were read');
      const expOutN = outLines.reduce((s, [, c]) => s + (S[c] || 0), 0);
      if (outLines.every(([, c]) => S[c] != null) && outLines.length && expOutN !== outs.length) bits.push('the summary counts ' + expOutN + ' withdrawals, ' + outs.length + ' were read');
      if (bits.length) checks.push({ key: 'counts', sev: 'warn', state: 'warn', label: 'Number of transactions matches the summary', detail: bits.join('; ')[0].toUpperCase() + bits.join('; ').slice(1) + '. A line may be missing or merged.' });
      else if (S.depositCount != null || outLines.length) checks.push({ key: 'counts', sev: 'warn', state: 'pass', label: 'Number of transactions matches the summary', detail: 'Counts agree.' });
    }
    if (hasBal && S.depositTotal != null && outLines.length) {
      const self = needNet - (cents(S.depositTotal) - expOut);
      if (self !== 0) { checks.push({ key: 'selfsum', sev: 'warn', state: 'warn', label: 'The summary adds up on its own', detail: 'Beginning ' + fmt(m.begin) + ', ' + fmt(S.depositTotal) + ' in, ' + fmtC(expOut) + ' out does not give ' + fmt(m.end) + ' (off by ' + fmtC(Math.abs(self)) + '). A summary figure may be misread, or the summary has another line (fees, interest) that was not read.' }); }
      else checks.push({ key: 'selfsum', sev: 'warn', state: 'pass', label: 'The summary adds up on its own', detail: 'The summary figures agree with the balances.' });
    }

    // 3. daily balances (banks)
    const daily = (m.daily || []).filter(x => x && x.date && x.bal != null).sort((a, b) => a.date.localeCompare(b.date));
    if (kind === 'bank' && daily.length && m.begin != null) {
      const pts = [{ date: '', bal: cents(m.begin) }].concat(daily.map(x => ({ date: x.date, bal: cents(x.bal) })));
      if (m.end != null && m.periodEnd && daily[daily.length - 1].date < m.periodEnd) pts.push({ date: m.periodEnd, bal: cents(m.end) });
      const bad = [];
      for (let k = 1; k < pts.length; k++) {
        const prev = pts[k - 1], cur = pts[k];
        const idx = rows.map((_, i) => i).filter(i => rowDate(i) && (!prev.date || rowDate(i) > prev.date) && rowDate(i) <= cur.date);
        const D = (cur.bal - prev.bal) - sumC(idx);
        if (D) bad.push({ k, idx, D, prev, cur });
      }
      const covered = rows.filter(r => r.date).length;
      if (!bad.length) checks.push({ key: 'daily', sev: 'fail', state: 'pass', label: 'Daily balances follow from the rows', detail: daily.length + ' daily balances checked, every one matches.' });
      else {
        const handled = new Set(); let unexplained = 0;
        bad.forEach((b, n) => {
          const nx = bad[n + 1];
          if (nx && nx.k === b.k + 1 && nx.D === -b.D) { handled.add(nx.k); hints.push('The balance shown for ' + b.cur.date + ' (' + fmtC(b.cur.bal) + ') looks misread: the rows before and after it are off by the same amount in opposite directions.'); return; }
          if (handled.has(b.k)) return;
          unexplained++; dailyLocalized = true;
          const span = (b.prev.date || 'start') + ' to ' + b.cur.date;
          if (!b.idx.length) hints.push('Between ' + span + ' the balance moved ' + fmtC(Math.abs(b.D)) + ' but no rows were read. A transaction may be missing.');
          else {
            diagnose(b.idx, b.D, span);
            if (!b.idx.some(i => sus[i])) b.idx.forEach(i => mark(i, 'The daily balances do not follow from the rows on these dates (' + span + ').'));   // no single likely row: show them all
          }
        });
        checks.push({ key: 'daily', sev: 'fail', state: unexplained ? 'fail' : 'warn', label: 'Daily balances follow from the rows', detail: unexplained ? bad.length + ' of ' + (pts.length - 1) + ' stretches between daily balances do not add up' + (covered ? '' : ' (rows have no dates)') + '.' : 'A daily balance looks misread, but the rows themselves agree with the neighbouring balances.' });
      }
    } else if (kind === 'bank') checks.push({ key: 'daily', sev: 'fail', state: 'skip', label: 'Daily balances follow from the rows', detail: 'No daily balance list found.' });

    if (balanceGap && !dailyLocalized) diagnose(rows.map((_, i) => i), balanceGap, '');

    // 4. row sanity
    const seenChecks = {};
    rows.forEach((r, i) => {
      if (!r.date) mark(i, 'The date could not be read.');
      else if (m.periodStart && m.periodEnd && (dayNum(r.date) < dayNum(m.periodStart) - 3 || dayNum(r.date) > dayNum(m.periodEnd) + 3)) mark(i, 'The date is outside the statement period.');
      if (!amt(i)) mark(i, 'No amount.');
      if (!String(r.payee || '').trim() && !r.checkNum) mark(i, 'No description.');
      if (r.unsure) mark(i, r.unsureWhy || 'The AI said this line was hard to read.');
      if (r.checkNum) { const k = String(Number(r.checkNum)); if (seenChecks[k] != null) { mark(i, 'Check ' + k + ' appears twice.'); mark(seenChecks[k], 'Check ' + k + ' appears twice.'); } else seenChecks[k] = i; }
    });
    const anyFail = checks.some(c => c.state === 'fail'), anyWarn = checks.some(c => c.state === 'warn');
    const strong = checks.some(c => c.key === 'balance' && c.state === 'pass') || (depOk === true && outOk === true);
    let level = anyFail ? 'fail' : strong ? (anyWarn ? 'warn' : 'pass') : 'unverified';
    if (!rows.length) { level = 'fail'; hints.unshift('No transactions were read from this statement.'); }
    if (level === 'fail' && !anyFail) level = 'unverified';
    // a row marked only because of a failing total shows as "likely misread"; rows marked while everything balances stay quiet unless the date/amount is unusable
    if (level === 'pass') Object.keys(sus).forEach(i => { const w = sus[i].why.filter(x => /could not be read|No amount|outside the statement|appears twice/.test(x)); if (w.length) sus[i].why = w; else delete sus[i]; });
    return { level, checks, hints, suspects: sus, flagged: Object.keys(sus).length, inC, outC, diff: hasBal ? (needNet - netC) / 100 : null, needsConfirm: level === 'fail' || level === 'unverified', rowsRead: rows.length };
  }

  // ---------- check pictures: fill in check rows the list page didn't give ----------
  // found: [{ n, amount, date (ISO or ''), payee }]. Adds a row for each check number not already there. Returns how many were added.
  function addCheckRows(st, found) {
    const have = new Set(st.rows.filter(r => r.checkNum).map(r => String(Number(r.checkNum))));
    let n = 0;
    (found || []).forEach(f => {
      const key = f.n ? String(Number(f.n)) : ''; if (!key || key === '0' || have.has(key) || !(f.amount > 0)) return;
      have.add(key); n++;
      st.rows.push({ date: f.date || st.periodEnd || '', payee: 'CHECK ' + f.n, memo: f.payee ? 'Paid to ' + f.payee + ' (read from the check picture)' : 'Read from the check picture', amount: -Math.abs(f.amount), checkNum: String(f.n), unsure: !f.date, unsureWhy: 'From the check picture. The date is the date written on the check, so the bank\'s paid date may differ.', fromCheck: true });
    });
    return n;
  }
  // do we need to read check pictures? (the list of checks is missing or short)
  function needsChecks(st) {
    if (!st.checkPages || !st.checkPages.length) return false;
    const have = st.rows.filter(r => r.checkNum).length, S = st.summary || {};
    if (!have) return true;
    return S.checkCount != null && S.checkCount > have;
  }

  // ---------- finding separate pictures (checks) on a scanned page ----------
  // gray: Uint8Array (w*h, 0 black .. 255 white). Returns boxes {x,y,w,h} for blocks of ink separated by clear white space.
  function findPictureBoxes(gray, w, h) {
    const ink = (x, y) => gray[y * w + x] < 232;
    const rowInk = new Array(h).fill(0);
    for (let y = 0; y < h; y++) { let c = 0; for (let x = 0; x < w; x++) if (ink(x, y)) c++; rowInk[y] = c / w; }
    const segs = (prof, minFill, gap, minLen) => {
      const out = []; let s = -1, last = -1;
      for (let i = 0; i < prof.length; i++) {
        if (prof[i] > minFill) { if (s < 0) s = i; last = i; }
        else if (s >= 0 && i - last > gap) { if (last - s + 1 >= minLen) out.push([s, last]); s = -1; }
      }
      if (s >= 0 && last - s + 1 >= minLen) out.push([s, last]);
      return out;
    };
    const boxes = [];
    segs(rowInk, 0.015, Math.max(3, Math.round(h * 0.02)), Math.round(h * 0.06)).forEach(([y0, y1]) => {
      const colInk = new Array(w).fill(0); for (let x = 0; x < w; x++) { let c = 0; for (let y = y0; y <= y1; y++) if (ink(x, y)) c++; colInk[x] = c / (y1 - y0 + 1); }
      segs(colInk, 0.015, Math.max(3, Math.round(w * 0.025)), Math.round(w * 0.12)).forEach(([x0, x1]) => boxes.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }));
    });
    return boxes;
  }

  // ---------- the reader: pages → AI → statements ----------
  const cancelled = () => { const e = new Error('Cancelled.'); e.cancelled = true; return e; };
  const OFFLINE = /not connected|AI PC is not|not running on the AI PC|Server error 503/i;
  // opts: { doc, render(pageNo)→jpeg data URL, post(path, body), onProgress(info), isCancelled(), readChecks(pageNo, pagePicture)→[{n,amount,date,payee}], today }
  async function read(o) {
    const n = o.doc.numPages, pages = [], failed = [];
    for (let p = 1; p <= n; p++) {
      if (o.isCancelled && o.isCancelled()) throw cancelled();
      o.onProgress && o.onProgress({ stage: 'page', page: p, pages: n, msg: 'The AI is reading page ' + p + ' of ' + n + '…' });
      let img = null; try { img = await o.render(p); } catch (e) { failed.push({ page: p, why: 'could not draw the page' }); pages.push({ page: p, failed: true, rows: [], daily: [] }); continue; }
      let raw = null, err = null;
      for (let attempt = 0; attempt < 2 && !raw; attempt++) {
        if (o.isCancelled && o.isCancelled()) throw cancelled();
        try { raw = await o.post('/api/ai/statement-page', { image: img, page: p, pages: n }); }
        catch (e) { err = e; if (/does not know|Update Ledger Desk AI/i.test(e.message || '')) { e.tooOld = true; throw e; } if (OFFLINE.test(e.message || '') || e.status === 503) { const x = new Error(e.message); x.offline = true; throw x; } }
      }
      if (!raw) { failed.push({ page: p, why: err ? err.message : 'no answer' }); pages.push({ page: p, failed: true, rows: [], daily: [] }); continue; }
      pages.push(normalizePage(raw, p));
    }
    const sts = build(pages, { today: o.today });
    sts.forEach(s => failed.forEach(f => s.warn.push('Page ' + f.page + ' could not be read (' + f.why + '), so transactions on it are missing.')));
    for (const st of sts) {
      st.checksAdded = 0;
      if (o.readChecks && needsChecks(st)) {
        const found = [];
        for (const pg of st.checkPages) {
          if (o.isCancelled && o.isCancelled()) throw cancelled();
          o.onProgress && o.onProgress({ stage: 'checks', page: pg, pages: n, msg: 'The AI is reading the check pictures on page ' + pg + '…' });
          try { (await o.readChecks(pg)).forEach(c => found.push(c)); } catch (e) { if (e.cancelled) throw e; st.warn.push('The check pictures on page ' + pg + ' could not be read (' + e.message + ').'); }
        }
        found.forEach(c => { if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date || '')) c.date = ''; });
        st.checksAdded = addCheckRows(st, found);
        st.rows.sort((x, y) => (x.date || '').localeCompare(y.date || ''));
        if (st.checksAdded) st.warn.push(st.checksAdded + ' check' + (st.checksAdded === 1 ? '' : 's') + ' came from the check pictures (the list of checks was missing). Their dates are the dates written on the checks.');
      }
      st.validation = validate(st);
    }
    return { statements: sts, pages: n, failed };
  }

  // Draw one page to a picture for the AI: about 1600 px on the long side, white background.
  async function renderPage(doc, p, maxSide, quality) {
    const page = await doc.getPage(p), v0 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(4, (maxSide || 1600) / Math.max(v0.width, v0.height)) });
    const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: g, viewport: vp }).promise;
    return { cv, dataUrl: cv.toDataURL('image/jpeg', quality || 0.85) };
  }
  // Is this PDF just pictures? (pdfstmt.js gives how much text it found)
  const looksScanned = r => !!r && (r.txns || []).length < 3 && (r.text || 0) < Math.max(200, 150 * (r.pages || 1));

  root.LedgerScanned = { num, parseDate, normalizePage, groupPages, build, validate, addCheckRows, needsChecks, findPictureBoxes, read, renderPage, looksScanned, fmt, resolveDate };
})(typeof window !== 'undefined' ? window : globalThis);
