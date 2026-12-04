/* Ledger Desk CSV statements: reads a bank or card CSV download. Plain logic, no DOM (tested in Node: ledger/test/csvstmt.test.mjs).
   amount below zero = money out, above zero = money in (same as every other statement in Ledger Desk).
   When the file does not say which way is which, build() says in plain words what it decided and why (`assumed`).
   Nothing here imports anything: the Import page asks the owner first. */
(function (root) {
  'use strict';

  const NO_STMT = 'This file does not look like a bank or card download: no date and amount columns were found.';
  const r2 = n => Math.round(n * 100) / 100;
  const norm = s => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();

  // ---------- reading the table ----------
  function parseWith(text, d) {
    const rows = [], lines = [];
    let row = [], cell = '', inQ = false, line = 1, rowLine = 1;
    const endCell = () => { row.push(cell.trim()); cell = ''; };
    const endRow = () => { endCell(); if (row.some(c => c !== '')) { rows.push(row); lines.push(rowLine); } row = []; rowLine = line; };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
        else { if (c === '\n') line++; cell += c; }
      } else if (c === '"' && cell.trim() === '') { inQ = true; cell = ''; }
      else if (c === d) endCell();
      else if (c === '\r' || c === '\n') { if (c === '\r' && text[i + 1] === '\n') i++; line++; endRow(); rowLine = line; }
      else cell += c;
    }
    if (cell !== '' || row.length) endRow();
    rows.forEach(r => r.forEach((c, i) => { const m = /^="(.*)"$/.exec(c); if (m) r[i] = m[1]; }));
    rows.lines = lines;
    return rows;
  }
  function parseTable(text) {
    text = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    let best = null;
    [',', ';', '\t', '|'].forEach((d, k) => {
      const rows = parseWith(text.slice(0, 80000), d).slice(0, 30);
      if (!rows.length) return;
      const freq = {}; rows.forEach(r => { freq[r.length] = (freq[r.length] || 0) + 1; });
      let mode = 0, mf = 0; Object.keys(freq).forEach(n => { if (freq[n] > mf || (freq[n] === mf && +n > mode)) { mode = +n; mf = freq[n]; } });
      if (mode < 2) return;
      const score = mf / rows.length;
      if (!best || score > best.score + 1e-9 || (Math.abs(score - best.score) < 1e-9 && mode > best.mode)) best = { d, score, mode, k };
    });
    const delimiter = best ? best.d : ',';
    const rows = parseWith(text, delimiter);
    return { rows, delimiter };
  }

  // ---------- dates and money ----------
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const iso = (y, m, d) => {
    y = +y; m = +m; d = +d;
    if (y < 100) y += 2000;
    if (y < 1900 || y > 2099 || m < 1 || m > 12 || d < 1) return '';
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return '';
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  };
  function splitDate(s) {   // → { kind: 'ymd'|'abc'|'done', ... } or null
    s = String(s == null ? '' : s).trim().replace(/(?:[ T]+\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?\s*(?:[ap]\.?m\.?)?\s*(?:z|[+-]\d{2}:?\d{2})?)$/i, '').trim();
    let m;
    if ((m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/.exec(s))) return { kind: 'ymd', v: iso(m[1], m[2], m[3]) };
    if ((m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})$/.exec(s))) return { kind: 'abc', a: +m[1], b: +m[2], c: m[3] };
    if ((m = /^(\d{1,2})[- ]([a-z]{3,9})\.?[- ,]+(\d{4}|\d{2})$/i.exec(s)) && MONTHS[m[2].slice(0, 4).toLowerCase()] || (m = /^(\d{1,2})[- ]([a-z]{3,9})\.?[- ,]+(\d{4}|\d{2})$/i.exec(s)) && MONTHS[m[2].slice(0, 3).toLowerCase()])
      return { kind: 'done', v: iso(m[3].length === 2 ? +m[3] : m[3], MONTHS[m[2].slice(0, 4).toLowerCase()] || MONTHS[m[2].slice(0, 3).toLowerCase()], m[1]) };
    if ((m = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4}|\d{2})$/i.exec(s)) && (MONTHS[m[1].slice(0, 4).toLowerCase()] || MONTHS[m[1].slice(0, 3).toLowerCase()]))
      return { kind: 'done', v: iso(m[3], MONTHS[m[1].slice(0, 4).toLowerCase()] || MONTHS[m[1].slice(0, 3).toLowerCase()], m[2]) };
    return null;
  }
  // order: 'MDY' | 'DMY' (used for a/b/c dates)
  function parseDate(s, order) {
    const p = splitDate(s); if (!p) return '';
    if (p.kind === 'ymd' || p.kind === 'done') return p.v;
    return order === 'DMY' ? iso(p.c, p.b, p.a) : iso(p.c, p.a, p.b);
  }
  function detectOrder(values) {
    let dmy = false;
    values.forEach(v => { const p = splitDate(v); if (p && p.kind === 'abc' && p.a > 12 && p.b <= 12) dmy = true; });
    return dmy ? 'DMY' : 'MDY';
  }
  function parseMoney(s) {
    if (s == null) return null;
    let t = String(s).trim(); if (!t) return null;
    let neg = false;
    let m;
    if ((m = /^(.*?)\s*(CR|DR)\.?$/i.exec(t)) && /\d/.test(m[1])) { neg = /dr/i.test(m[2]); t = m[1]; }
    if (/^\(.*\)$/.test(t)) { neg = !neg; t = t.slice(1, -1); }
    t = t.replace(/[$\s]/g, '');
    if (/-$/.test(t)) { neg = !neg; t = t.slice(0, -1); }
    if (/^[-−]/.test(t)) { neg = !neg; t = t.slice(1); }
    else if (/^\+/.test(t)) t = t.slice(1);
    t = t.replace(/^\$/, '');
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
    else if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    const n = parseFloat(t); if (!isFinite(n)) return null;
    return neg ? -n : n;
  }

  // ---------- the header ----------
  const DATE_WORD = /date|posted|posting|\bpost\b/, MONEY_WORD = /amount|debit|credit|withdraw|deposit|money (in|out)|paid (in|out)|charge|principal/;   // principal: a loan payment list with no Amount column still has a header
  function findHeader(rows) {
    for (let i = 0; i < Math.min(rows.length, 40); i++) {
      const r = rows[i];
      if (r.filter(c => c !== '').length < 2) continue;
      if (r.some(c => c !== '' && (splitDate(c) || parseMoney(c) !== null))) continue;
      const di = r.findIndex(c => DATE_WORD.test(norm(c))), mi = r.findIndex((c, k) => k !== di && MONEY_WORD.test(norm(c)));
      if (di >= 0 && mi >= 0) return { at: i, names: r.map((c, k) => c || 'Column ' + (k + 1)) };
    }
    const n = rows.reduce((a, r) => Math.max(a, r.length), 0);
    return { at: -1, names: Array.from({ length: n }, (_, k) => 'Column ' + (k + 1)) };
  }

  // ---------- guessing the columns ----------
  const dataOf = (rows, header) => rows.slice(header.at + 1);
  function guess(rows, header) {
    const data = dataOf(rows, header), names = header.names.map(norm), n = names.length;
    const col = (i, r) => (r[i] == null ? '' : r[i]);
    const vals = i => data.map(r => col(i, r)).filter(c => c !== '');
    const lenient = (good, all) => { const sh = all ? good / all : 0; return sh >= 0.8 || (all - good <= 2 && good >= 2 * (all - good) && good >= 2) ? Math.max(sh, 0.8) : sh; };   // a few stray rows (Total, section titles) do not spoil a column
    const dateShare = (i, order) => { const v = vals(i); return lenient(v.filter(x => parseDate(x, order)).length, v.length); };
    const moneyShare = i => { const v = vals(i); return lenient(v.filter(x => parseMoney(x) !== null).length, v.length); };
    const hasHeader = header.at >= 0;
    const map = { date: -1, payee: -1, amount: -1, debit: -1, credit: -1, balance: -1, check: -1, memo: -1, type: -1, status: -1, account: -1 };
    const used = new Set();
    let sure = true;
    const tier = (tiers, test) => {
      if (!hasHeader) return null;
      for (const re of tiers) {
        const c = []; for (let i = 0; i < n; i++) if (!used.has(i) && re.test(names[i]) && test(i)) c.push(i);
        if (c.length) return { i: c[0], amb: c.length > 1 };
      }
      return null;
    };
    const take = (role, found) => { map[role] = found.i; used.add(found.i); if (found.amb) sure = false; };

    // date
    const allDates = []; for (let i = 0; i < n; i++) if (DATE_WORD.test(names[i]) || !hasHeader) data.forEach(r => allDates.push(col(i, r)));
    const ord = i => detectOrder(vals(i));
    let f = tier([/^(posting|post|posted) ?date$|^posted$|^posting$/, /^(transaction|trans\.?|tran\.?) ?date$/, /^date$/, /date/], i => dateShare(i, ord(i)) >= 0.8);
    if (f) take('date', f);
    else {
      sure = false;
      for (let i = 0; i < n; i++) if (!used.has(i) && dateShare(i, ord(i)) >= 0.8) { map.date = i; used.add(i); break; }
    }
    const dateOrder = map.date >= 0 ? ord(map.date) : 'MDY';

    // money
    const NOT_AMT = /balance|available|\bdue\b|limit|\bdate\b/;
    f = tier([/^(transaction |trans\.? )?amount$/, /amount/], i => !NOT_AMT.test(names[i]) && !/\//.test(names[i]) && moneyShare(i) >= 0.8 && vals(i).length > 0);
    if (f) take('amount', f);
    else {
      const dr = tier([/^(debits?|withdrawals?|money out|paid out|charges?)$/, /debit|withdraw|money out|paid out|charge/], i => !/\/|limit|balance/.test(names[i]) && (moneyShare(i) >= 0.8 || !vals(i).length));
      const cr = tier([/^(credits?|deposits?|money in|paid in)$/, /credit|deposit|money in|paid in/], i => !/\/|limit|balance|card/.test(names[i]) && (moneyShare(i) >= 0.8 || !vals(i).length) && i !== (dr ? dr.i : -1));
      if (dr) take('debit', dr);
      if (cr) take('credit', cr);
      if ((dr && !cr) || (!dr && cr)) sure = false;
      if (!dr && !cr) {
        sure = false;
        for (let i = 0; i < n; i++) if (!used.has(i) && vals(i).length && moneyShare(i) >= 0.8 && dateShare(i, dateOrder) < 0.5) { map.amount = i; used.add(i); break; }
      }
    }

    // balance, check, status, account
    f = tier([/^(running )?balance$|running bal|ledger balance/, /^available balance$|balance/], i => !/begin|opening|ending|closing|previous|prior/.test(names[i]) && moneyShare(i) >= 0.8 && vals(i).length > 0);
    if (f) { map.balance = f.i; used.add(f.i); }
    f = tier([/check|cheque|slip/], i => !/amount/.test(names[i]));
    if (f) { map.check = f.i; used.add(f.i); }
    f = tier([/^status$/], () => true); if (f) { map.status = f.i; used.add(f.i); }
    f = tier([/^(account|acct)( ?(#|no\.?|number|num|name))?$/, /card (no\.?|number|#|num)$/, /^card$/], () => true); if (f) { map.account = f.i; used.add(f.i); }

    // type: a column called details / type whose values are a few short words
    const typeLike = i => { const v = Array.from(new Set(vals(i).map(norm))); return v.length > 0 && v.length <= 12 && v.every(x => x.length <= 20 && x.split(' ').length <= 2 && !/\d{3}/.test(x)); };
    f = tier([/^(dr ?\/ ?cr|cr ?\/ ?dr|dr cr|cr dr|debit ?\/ ?credit|credit ?\/ ?debit|credit debit indicator|debit credit indicator|(credit|debit) or (debit|credit)|indicator)$/, /^(details|type|transaction type|trans\.? type|tran\.? type|transaction)$/], typeLike);
    if (f) { map.type = f.i; used.add(f.i); }

    // payee
    const textual = i => { const v = vals(i); return v.length > 0 && v.filter(x => parseMoney(x) === null && !splitDate(x)).length / v.length >= 0.6; };
    f = tier([/^description$/, /description/, /^(payee|merchant|name|narrative|original description|transaction|details)$/, /payee|merchant|narrative/], i => !/date|amount|type|status|id$/.test(names[i]) && textual(i));
    if (f) take('payee', f);
    else {
      let bi = -1, bl = 0;
      for (let i = 0; i < n; i++) { if (used.has(i) || !textual(i)) continue; const L = vals(i).reduce((a, x) => a + x.length, 0) / vals(i).length; if (L > bl) { bl = L; bi = i; } }
      if (bi >= 0) { map.payee = bi; used.add(bi); sure = false; }
    }

    // memo
    f = tier([/^memo|^notes?$|^reference$/, /category|^labels?$/], i => i !== map.payee && textual(i)); if (f) { map.memo = f.i; used.add(f.i); }

    if (map.date < 0 || (map.amount < 0 && map.debit < 0 && map.credit < 0)) sure = false;
    map.dateOrder = dateOrder; map.sure = sure;
    return map;
  }

  function readAs(header, map) {
    const q = i => '"' + header.names[i] + '"', out = [];
    if (map.date >= 0) out.push('Date = ' + q(map.date));
    if (map.payee >= 0) out.push('Description = ' + q(map.payee));
    if (map.amount >= 0) out.push('Amount = ' + q(map.amount));
    else { if (map.debit >= 0) out.push('Money out = ' + q(map.debit)); if (map.credit >= 0) out.push('Money in = ' + q(map.credit)); }
    return out.join(' · ');
  }

  // ---------- building the transactions ----------
  const OUT_WORDS = new Set(['debit', 'dr', 'sale', 'purchase', 'withdrawal', 'withdraw', 'fee', 'charge', 'check', 'cheque']);
  const IN_WORDS = new Set(['credit', 'cr', 'deposit', 'refund', 'return']);
  function typeDir(word) {
    const t = norm(word).split(/[^a-z]+/).filter(Boolean);
    const o = t.some(x => OUT_WORDS.has(x)), i = t.some(x => IN_WORDS.has(x));
    return o && !i ? -1 : i && !o ? 1 : 0;
  }
  const short = s => { s = s.replace(/\s+/g, ' '); return s.length > 90 ? s.slice(0, 90) + '…' : s; };

  function build(rows, header, map, opts) {
    opts = opts || {};
    const kind = opts.kind === 'credit' || opts.kind === 'bank' ? opts.kind : '';
    const useDC = map.amount < 0;
    if (map.date < 0 || (map.amount < 0 && map.debit < 0 && map.credit < 0)) throw new Error(NO_STMT);
    const data = dataOf(rows, header), start = header.at + 1;
    const cellOf = (r, i) => (i >= 0 && r[i] != null ? r[i] : '');
    const order = detectOrder(data.map(r => cellOf(r, map.date)));
    const skipped = [], recs = [];
    let pending = 0, zero = 0;
    data.forEach((r, k) => {
      const line = rows.lines ? rows.lines[start + k] : start + k + 1;
      if (map.status >= 0 && /pend/i.test(cellOf(r, map.status))) { pending++; return; }
      const date = parseDate(cellOf(r, map.date), order);
      let a = null;
      if (!useDC) a = parseMoney(cellOf(r, map.amount));
      else {
        const d = parseMoney(cellOf(r, map.debit)), c = parseMoney(cellOf(r, map.credit));
        if (d !== null || c !== null) a = (c !== null ? Math.abs(c) : 0) - (d !== null ? Math.abs(d) : 0);
      }
      if (!date || a === null) { skipped.push({ line, why: !date && a === null ? 'no date or amount' : !date ? 'no date' : 'no amount', text: short(r.filter(Boolean).join(' ')) }); return; }
      a = r2(a);
      if (a === 0) zero++;
      const bal = map.balance >= 0 ? parseMoney(cellOf(r, map.balance)) : null;
      recs.push({ line, r, date, a, bal, zero: a === 0, type: cellOf(r, map.type) });
    });

    // ---- amounts with no minus sign anywhere, and a type column (Debit / Credit) on every row: the type gives the direction row by row ----
    let perRow = false, typeGaps = null;
    if (!useDC && map.type >= 0) {
      const nz = recs.filter(x => !x.zero), dirs = nz.map(x => typeDir(x.type));
      const oneSign = nz.length >= 2 && (nz.every(x => x.a > 0) || nz.every(x => x.a < 0));
      if (oneSign && dirs.some(d => d < 0) && dirs.some(d => d > 0)) {
        const unknown = nz.filter((x, k) => !dirs[k]), plus = nz[0].a > 0;
        nz.forEach((x, k) => { if (dirs[k]) x.a = r2(dirs[k] * Math.abs(x.a)); });   // rows whose type word is not known keep the sign they have in the file
        perRow = true;
        if (unknown.length) typeGaps = { n: unknown.length, words: Array.from(new Set(unknown.map(x => String(x.type || '').trim() || '(blank)'))).slice(0, 4), as: plus ? 'money in' : 'money out' };
      }
    }

    // ---- running balance: which way is the file, and which way does money move the balance ----
    let check = { state: 'none' }, balDir = null, chrono = recs.slice(), topDown = null, s = 1, balneg = false;
    const withBal = recs.filter(x => x.bal !== null);
    if (map.balance >= 0 && withBal.length >= 2) {
      const pairs = []; for (let i = 1; i < recs.length; i++) if (recs[i].bal !== null && recs[i - 1].bal !== null) pairs.push([recs[i - 1], recs[i]]);
      const evalC = (td, sg) => {
        let nz = 0, nzOk = 0, ok = 0; const breaks = [];
        pairs.forEach(([p, q]) => {
          const e = td ? p : q, l = td ? q : p;
          const good = Math.abs(l.bal - (e.bal + sg * l.a)) < 0.005;
          if (good) ok++; else breaks.push(l.line);
          if (l.a !== 0) { nz++; if (good) nzOk++; }
        });
        return { td, sg, nz, nzOk, ok, total: pairs.length, breaks };
      };
      const dated = recs.map(x => x.date); let asc = 0, desc = 0; for (let i = 1; i < dated.length; i++) { if (dated[i] > dated[i - 1]) asc++; else if (dated[i] < dated[i - 1]) desc++; }
      const datesTd = asc >= desc;
      const combos = [evalC(true, 1), evalC(true, -1), evalC(false, 1), evalC(false, -1)];
      combos.sort((x, y) => (y.nzOk - x.nzOk) || (y.ok - x.ok) || ((y.td === datesTd) - (x.td === datesTd)) || (y.sg - x.sg));
      const best = combos[0];
      if (pairs.length && best.nz >= 1 && best.nzOk / best.nz >= 0.5) { topDown = best.td; s = best.sg; }
      else { topDown = datesTd; s = 1; }
      chrono = topDown ? recs.slice() : recs.slice().reverse();
      const fb = chrono.find(x => x.bal !== null), lb = chrono.slice().reverse().find(x => x.bal !== null);
      const res = evalC(topDown, s);
      check = { state: res.breaks.length ? 'fail' : 'pass', begin: r2(fb.bal - s * fb.a), end: lb.bal, breaks: res.breaks.slice(0, 20) };
      if (best.nz >= 2 && best.nzOk / best.nz >= 0.8 && res.total) balDir = { s };
      balneg = withBal.filter(x => x.bal < 0).length > withBal.length / 2;
    } else {
      let asc = 0, desc = 0; for (let i = 1; i < recs.length; i++) { if (recs[i].date > recs[i - 1].date) asc++; else if (recs[i].date < recs[i - 1].date) desc++; }
      topDown = asc >= desc; chrono = topDown ? recs.slice() : recs.slice().reverse();
    }
    const order2 = topDown ? 'oldest-first' : 'newest-first';

    // ---- direction ----
    const warn = []; let f = 1, assumed = '', how = '';
    if (useDC) {
      assumed = 'Money out comes from the "' + header.names[map.debit >= 0 ? map.debit : map.credit] + '" column' + (map.debit >= 0 && map.credit >= 0 ? ' and money in from the "' + header.names[map.credit] + '" column' : map.debit >= 0 ? '' : ' (money in)') + '.';
      if (map.debit >= 0 && map.credit < 0) assumed = 'Amounts in the "' + header.names[map.debit] + '" column are money out.';
      if (map.credit >= 0 && map.debit < 0) assumed = 'Amounts in the "' + header.names[map.credit] + '" column are money in.';
      how = 'columns';
    } else {
      const nzRecs = recs.filter(x => !x.zero);
      // type column evidence
      let typeF = null;
      if (map.type >= 0) {
        let agree = 0, dis = 0;
        nzRecs.forEach(x => { const d = typeDir(x.type); if (!d) return; if ((d < 0) === (x.a < 0)) agree++; else dis++; });
        if (agree + dis >= 2 && agree + dis >= nzRecs.length * 0.3) typeF = dis > agree ? -1 : 1;
      }
      let balF = null;
      if (balDir) { const k = kind === 'credit' && !balneg ? -1 : 1; balF = balDir.s * k; }
      if (balF !== null) {
        f = balF; how = 'balance';
        assumed = kind === 'credit' && !balneg ? 'This file follows its running balance: purchases and charges make the amount owed go up.' : 'This file follows its running balance: withdrawals make it go down and deposits make it go up.';
        if (typeF !== null && typeF !== balF) warn.push('The type column and the running balance disagree about which rows are money out. Check the totals against your bank, and use the swap button if they are backwards.');
      } else if (typeF !== null) {
        f = typeF; how = 'type';
        assumed = 'The type column (' + header.names[map.type] + ') says which rows are money out and which are money in' + (f < 0 ? '. Its words and the signs in the file disagree, so the signs were turned around.' : ', and it matches the signs in the file.');
      } else if (kind === 'credit') {
        const plus = nzRecs.filter(x => x.a > 0).length, minus = nzRecs.length - plus;
        if (plus > minus) { f = -1; how = 'plusCard'; assumed = 'Most amounts in this file are plus. On a credit card file plus usually means a charge, so plus amounts are shown as money out.'; }
        else { f = 1; how = 'minusCard'; assumed = 'Minus amounts in this file are charges (money out) and plus amounts are payments or refunds (money in).'; }
      } else {
        f = 1; how = 'minus';
        assumed = 'Minus amounts in this file are money out.' + (kind === '' && recs.length && recs.every(x => x.a > 0) ? ' Every amount is plus: if this is a credit card, pick the credit card account.' : '');
      }
    }
    if (perRow) { if (how === 'type') how = 'typeRow'; assumed = 'No amount in this file has a minus sign, so the "' + header.names[map.type] + '" column says for each row whether it is money out or money in.' + (how === 'balance' ? ' The running balance agrees.' : ''); }
    if (typeGaps) warn.push('The "' + header.names[map.type] + '" column does not say which way the money went for ' + typeGaps.n + ' row' + (typeGaps.n === 1 ? '' : 's') + ' (' + typeGaps.words.join(', ') + '). ' + (typeGaps.n === 1 ? 'It is' : 'They are') + ' read as ' + typeGaps.as + ': check ' + (typeGaps.n === 1 ? 'it' : 'them') + ' before importing.');
    if (!useDC && !perRow && !typeGaps && kind === 'bank' && how === 'minus' && recs.filter(x => !x.zero).length >= 3 && recs.every(x => x.a >= 0)) assumed += ' Every amount is plus, so every row is read as money in. If these are payments or purchases, use the swap button.';
    if (opts.swap) { f = -f; assumed += ' You asked to swap money in and money out.'; }
    // does the money, the way it will be imported, move the file's own running balance the right way for this kind of account?
    check.follows = balDir ? f === balDir.s * (kind === 'credit' && !balneg ? -1 : 1) : null;

    // ---- the transactions (oldest first) ----
    const list = chrono.filter(x => !x.zero).map(x => ({ x, amount: r2(f * x.a) }));
    list.sort((p, q) => (p.x.date < q.x.date ? -1 : p.x.date > q.x.date ? 1 : 0));
    const seen = {};
    const txns = list.map(({ x, amount }) => {
      let payee = cellOf(x.r, map.payee).replace(/\s+/g, ' ').trim();
      let cn = cellOf(x.r, map.check).replace(/\D/g, ''); if (/^0*$/.test(cn)) cn = '';
      if (!payee) payee = cn ? 'CHECK ' + cn : (x.type || 'Transaction');
      const key = x.date + ':' + amount.toFixed(2) + ':' + payee.toUpperCase().replace(/\s+/g, ' ').slice(0, 40);
      seen[key] = (seen[key] || 0) + 1;
      return { date: x.date, payee, memo: cellOf(x.r, map.memo).replace(/\s+/g, ' ').trim(), amount, fitid: 'csv:' + key + ':' + seen[key], checkNum: cn };
    });
    return { txns, skipped, pending, zero, check, last4: findLast4(rows, header, map), assumed, how, warn, order: order2 };
  }

  // ---------- which account is it? (only when the file itself says) ----------
  function findLast4(rows, header, map) {
    const data = dataOf(rows, header);
    if (map.account >= 0) {
      const v = Array.from(new Set(data.map(r => (r[map.account] || '').trim()).filter(Boolean)));
      if (v.length === 1) { const d = v[0].replace(/\D/g, ''); if (d.length >= 4) return d.slice(-4); }
      if (v.length > 1) return '';
    }
    const pre = header.at >= 0 ? rows.slice(0, header.at) : [];
    for (const r of pre) {
      const t = r.join(' '), m = /(?:account|acct|card)\s*(?:number|no\.?|#|num|ending(?:\s+in)?|ends?(?:\s+in)?)\s*[:#-]?\s*([x*•.\-#\s]*\d[\d\- ]*)/i.exec(t);
      if (m) { const d = m[1].replace(/\D/g, ''); if (d.length >= 4) return d.slice(-4); }
      if (r.length >= 2) {   // "Account Number" , "XXXXXX1234" in two cells
        const k = r.findIndex(c => /^(account|acct|card)\s*(number|no\.?|#|num)?:?$/i.test(c));
        if (k >= 0 && r[k + 1]) { const d = r[k + 1].replace(/\D/g, ''); if (d.length >= 4) return d.slice(-4); }
      }
    }
    return '';
  }

  // one set of rows per account number when the file has several (same layout: the header stays, so build() works on each)
  function split(rows, header, map) {
    if (map.account < 0) return [{ value: '', rows }];
    const data = dataOf(rows, header), start = header.at + 1;
    const groups = []; let cur = null;
    const keep = rows.slice(0, start);
    data.forEach((r, k) => {
      const v = (r[map.account] || '').trim(), line = rows.lines ? rows.lines[start + k] : start + k + 1;
      const hasDate = !!parseDate(r[map.date] || '', 'MDY') || !!parseDate(r[map.date] || '', 'DMY');
      if (hasDate && !v) throw new Error('Some rows have a date but no account number, so this file cannot be split by account. Remove the other accounts from the file, or ask your bank for one account at a time.');
      if (hasDate) { cur = groups.find(g => g.value === v); if (!cur) { cur = { value: v, rows: keep.slice(), lines: rows.lines ? rows.lines.slice(0, start) : null }; groups.push(cur); } }
      else if (!cur) { cur = groups[0]; }
      if (cur) { cur.rows.push(r); if (cur.lines) cur.lines.push(line); }
    });
    if (!groups.length) return [{ value: '', rows }];
    groups.forEach(g => { if (g.lines) { g.rows.lines = g.lines; delete g.lines; } });
    return groups;
  }

  // ---------- a ledger or journal export (QuickBooks and the like) is not a statement ----------
  // Those list accounts by NAME with a Debit and a Credit column (a debit to a bank account there is money IN), or have a Split column.
  const LEDGER_EXPORT = 'This file lists several accounts by name with debit and credit columns, like a ledger or journal export. In those a debit to a bank account means money in, so it is not read as a bank download. To bring over a QuickBooks company, use Company & Backup › Restore from QuickBooks. If it did come from your bank, download one account at a time.';
  function looksLikeLedgerExport(rows, header, map) {
    if (header.at < 0) return false;
    const names = header.names.map(norm);
    if (names.some(n => /^split( account)?$/.test(n))) return true;
    if (map.account < 0 || map.debit < 0 || map.credit < 0) return false;
    const v = Array.from(new Set(dataOf(rows, header).map(r => (r[map.account] || '').trim()).filter(Boolean)));
    return v.length >= 2 && v.every(x => !/\d{3}/.test(x));
  }

  // ---------- a loan's payment list is not a statement ----------
  // A file with both a Principal and an Interest column lists loan payments. Each payment is partly interest and partly paying the loan
  // down, so its rows are never offered as statement transactions. This only adds the numbers up for the Import page to show.
  function loanInfo(rows, header, map) {
    if (header.at < 0 || map.date < 0) return null;
    const names = header.names.map(norm), find = re => names.findIndex(n => re.test(n));
    const pi = find(/principal/), ii = names.findIndex((n, k) => k !== pi && /interest/.test(n) && !/rate|%|apr/.test(n));
    if (pi < 0 || ii < 0) return null;
    const ei = find(/escrow/), li = names.findIndex((n, k) => k !== pi && k !== ii && /late|\bfees?\b/.test(n)), bi = map.balance >= 0 ? map.balance : find(/balance/);
    const ai = map.amount >= 0 && ![pi, ii, ei, li, bi].includes(map.amount) ? map.amount : -1;
    const data = dataOf(rows, header), cell = (r, i) => (i >= 0 && r[i] != null ? r[i] : '');
    const order = detectOrder(data.map(r => cell(r, map.date)));
    const num = (r, i) => { const v = i >= 0 ? parseMoney(cell(r, i)) : null; return v === null ? 0 : v; };
    let list = [];
    data.forEach(r => {
      const date = parseDate(cell(r, map.date), order); if (!date) return;
      if (parseMoney(cell(r, pi)) === null && parseMoney(cell(r, ii)) === null) return;
      const x = { date, principal: num(r, pi), interest: num(r, ii), escrow: num(r, ei), late: num(r, li), balance: bi >= 0 ? parseMoney(cell(r, bi)) : null };
      x.paid = ai >= 0 && parseMoney(cell(r, ai)) !== null ? num(r, ai) : r2(x.principal + x.interest + x.escrow + x.late);
      list.push(x);
    });
    if (!list.length) return null;
    if (list[0].date > list[list.length - 1].date) list.reverse();   // newest first in the file
    list = list.map((x, k) => ({ x, k })).sort((p, q) => (p.x.date < q.x.date ? -1 : p.x.date > q.x.date ? 1 : p.k - q.k)).map(o => o.x);
    const sum = k => r2(list.reduce((a, x) => a + x[k], 0));
    const flip = sum('paid') < 0 ? -1 : 1;   // some banks show every payment as a minus
    if (flip < 0) list.forEach(x => { ['paid', 'principal', 'interest', 'escrow', 'late'].forEach(k => { x[k] = r2(-x[k]); }); });
    const withBal = list.filter(x => x.balance !== null);
    return { count: list.length, from: list[0].date, to: list[list.length - 1].date, paid: sum('paid'), principal: sum('principal'), interest: sum('interest'), escrow: sum('escrow'), late: sum('late'),
      balance: withBal.length ? Math.abs(withBal[withBal.length - 1].balance) : null, payments: list.map(x => Object.assign({}, x, { balance: x.balance === null ? null : Math.abs(x.balance) })) };
  }

  // ---------- entering a loan's payment list: the plan (pure; nothing here changes the books) ----------
  // The house method: each payment in the bank account is pointed at the loan, and one line per payment is added on the loan account for
  // its interest, so the loan goes down only by the part that paid it down. This function only WORKS OUT what would happen.
  // Every amount comes from the file or from the books. Nothing is guessed. The page shows the plan and enters it when the owner clicks.
  const dayN = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;
  const dayBefore = d => { const t = new Date((dayN(d) - 1) * 86400000); return t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0') + '-' + String(t.getUTCDate()).padStart(2, '0'); };
  function loanPlan(loan, books) {
    const B = books || {}, L = B.loanId || '', txns = B.txns || [], bankIds = B.bankIds || [], regIds = B.registerIds || [], uncatIds = B.uncatIds || [];
    const catName = B.catName || (x => x || ''), balanceAt = B.balanceAt || (() => 0), booksStart = B.booksStart || '', loanStart = B.loanStart || '';
    const seen = {};
    const rows = loan.payments.map(p => {
      const key0 = p.date + ':' + p.paid.toFixed(2) + ':' + p.interest.toFixed(2); seen[key0] = (seen[key0] || 0) + 1;
      return Object.assign({}, p, { key: 'loan:' + key0 + ':' + seen[key0], bank: null, payPart: 'missing', intPart: 'none', latePart: 'none', state: 'enter', does: [] });
    });
    // a reversal, a negative part or escrow is not built: the row is left out and never takes a bank line
    rows.forEach(r => { r.unsupported = r.paid <= 0 || r.escrow !== 0 || r.principal < 0 || r.interest < 0 || r.late < 0; });
    // 1. the bank lines a payment could be: right amount, within 3 days, in a bank register, and under the loan, uncategorized or an ordinary category (never another account)
    const kindOf = t => (L && t.categoryId === L ? 'loan' : !t.categoryId || uncatIds.includes(t.categoryId) ? 'uncat' : regIds.includes(t.categoryId) ? '' : 'other');
    const rank = { loan: 0, uncat: 1, other: 2 };
    const cents = new Set(rows.map(r => Math.round(r.paid * 100)));   // only lines with an amount some payment has: keeps a big book fast
    const cands = txns.filter(t => cents.has(-Math.round(t.amount * 100)) && bankIds.includes(t.accountId) && !t.ignored && !t.transferWith && !t.matchOf && t.source !== 'opening' && kindOf(t))
      .map(t => ({ t, was: kindOf(t), n: dayN(t.date) })).sort((a, b) => a.n - b.n || (a.t.id < b.t.id ? -1 : 1));
    const used = new Set();
    const pairUp = only => { for (let gap = 0; gap <= 3; gap++) rows.forEach(r => {
      if (r.bank || r.unsupported) return;
      let best = null;
      cands.forEach(c => { if (used.has(c.t.id) || (only && c.was !== only) || Math.abs(c.t.amount + r.paid) >= 0.005 || Math.abs(c.n - dayN(r.date)) !== gap) return; if (!best || rank[c.was] < rank[best.was]) best = c; });
      if (best) { used.add(best.t.id); r.bank = { id: best.t.id, date: best.t.date, accountId: best.t.accountId, was: best.was, catName: best.was === 'loan' ? catName(best.t.categoryId) : best.was === 'uncat' ? 'Uncategorized' : catName(best.t.categoryId) }; }
    }); };
    // lines that already point at this loan are claimed first (even a day or two off), so a payment entered before is never entered again
    // through another line that happens to have the same amount; then the rest, same day first
    pairUp('loan'); pairUp('');
    // 2. interest and late lines already on the loan: ours (by fitid) first, then ones typed by hand (same day and amount). Each is used for one payment only.
    const onLoan = L ? txns.filter(t => t.accountId === L && !t.ignored && t.source !== 'opening') : [], taken = new Set();
    const find = fit => { const a = onLoan.find(t => !taken.has(t.id) && t.fitid === fit); if (a) { taken.add(a.id); return true; } return false; };
    const hand = (r, amt) => { const a = onLoan.find(t => !taken.has(t.id) && !/^loan:/.test(t.fitid || '') && t.date === r.date && Math.abs(t.amount + amt) < 0.005); if (a) { taken.add(a.id); return true; } return false; };
    rows.forEach(r => { r.intPart = r.interest > 0 ? (find(r.key) ? 'have' : 'add') : 'none'; r.latePart = r.late > 0 ? (find(r.key + ':late') ? 'have' : 'add') : 'none'; });
    rows.forEach(r => { if (r.intPart === 'add' && hand(r, r.interest)) r.intPart = 'have'; });
    rows.forEach(r => { if (r.latePart === 'add' && hand(r, r.late)) r.latePart = 'have'; });
    // 3. what happens to each payment
    rows.forEach(r => {
      r.payPart = r.bank ? (r.bank.was === 'loan' ? 'have' : 'point') : 'missing';
      if (!r.bank && booksStart && dayN(r.date) < dayN(booksStart) - 3) { r.state = 'before'; r.beforeWhy = 'books'; }
      else if (L && loanStart && r.date < loanStart && r.payPart !== 'have' && r.intPart !== 'have') { r.state = 'before'; r.beforeWhy = 'loan'; }
      else if (r.unsupported) r.state = 'unsupported';
      else if (r.payPart === 'missing' && r.intPart !== 'have') r.state = 'missing';
      else if (r.payPart === 'missing') { r.state = 'done'; r.payMissing = true; }
      else {
        if (r.payPart === 'point') r.does.push('point the payment at the loan');
        if (r.intPart === 'add') r.does.push('add the interest line');
        if (r.latePart === 'add') r.does.push('add the late charge line');
        r.state = r.does.length ? 'enter' : 'done';
      }
      if (r.state !== 'enter') r.does = [];
    });
    const counts = { enter: 0, done: 0, missing: 0, before: 0, unsupported: 0 };
    rows.forEach(r => { counts[r.state]++; });
    // 4. a new loan account, or one that has nothing in it yet, starts with what was owed before the first payment that is entered
    let opening = null;
    if (!L || !loanStart) {
      const F = rows.find(r => r.state === 'enter');
      if (F && F.balance != null) {
        const miss = rows.some(r => r.date < F.date && (r.state === 'missing' || r.state === 'unsupported'));   // those must stay before the loan's start for good
        // dated at the start of the books only when that is within about one payment period before F (the loan was already there when the
        // books began, and no payment can lie in between); otherwise the day before F, so earlier balance sheets do not show a loan too soon
        const near = B.openingDate && B.openingDate < F.date && dayN(F.date) - dayN(B.openingDate) <= 35;
        opening = { amount: r2(F.balance + F.principal), date: near && !miss ? B.openingDate : dayBefore(F.date) };
      }
    }
    // 5. the check: after the last payment that can be trusted, do the books owe what the bank's list says?
    let check = null;
    const live = rows.filter(r => r.state !== 'before'), stop = live.findIndex(r => r.state === 'missing' || r.state === 'unsupported' || r.payMissing);
    const upto = stop < 0 ? live : live.slice(0, stop), K = upto[upto.length - 1];
    if (K && K.balance != null && !rows.some((r, i) => i > rows.indexOf(K) && r.date === K.date)) {
      let D = K.date, sum = opening ? opening.amount : 0;
      upto.forEach(r => { if (r.bank && r.bank.date > D) D = r.bank.date; sum += (r.intPart === 'add' ? r.interest : 0) + (r.latePart === 'add' ? r.late : 0) - (r.payPart === 'point' ? r.paid : 0); });
      const book = r2(balanceAt(D) + sum);
      check = { at: K.date, book, bank: K.balance, match: Math.abs(book - K.balance) < 0.005 };
    }
    return { rows, todo: counts.enter, counts, opening, check, escrow: rows.some(r => r.escrow !== 0) };
  }

  function looksLikeCsv(name, type, text) {
    if (/\.csv$/i.test(name || '') || /csv/i.test(type || '')) return true;
    if (/\.(txt|tsv)$/i.test(name || '') || !name) {
      const t = parseTable(String(text || '').replace(/^\uFEFF/, '').slice(0, 6000));
      const rs = t.rows.slice(0, 6);
      return rs.length >= 2 && rs.filter(r => r.length >= 2).length >= Math.min(rs.length, 3) && !/^\s*(OFXHEADER|<OFX)/i.test(text);
    }
    return false;
  }

  // the whole reading of a file: parts (one per account number), each ready for build()
  function open(text) {
    const t = parseTable(text);
    if (t.rows.length < 2) throw new Error(NO_STMT);
    const header = findHeader(t.rows), map = guess(t.rows, header);
    if (map.date < 0 || (map.amount < 0 && map.debit < 0 && map.credit < 0)) throw new Error(NO_STMT);
    if (looksLikeLedgerExport(t.rows, header, map)) throw new Error(LEDGER_EXPORT);
    const loan = loanInfo(t.rows, header, map);
    if (loan) return { rows: t.rows, delimiter: t.delimiter, header, map, parts: [], loan };   // a loan payment list: nothing to import as a statement
    const parts = split(t.rows, header, map);
    return { rows: t.rows, delimiter: t.delimiter, header, map, parts, loan: null };
  }

  root.LedgerCsv = { parseTable, findHeader, guess, build, split, looksLikeCsv, open, loanInfo, loanPlan, looksLikeLedgerExport, parseDate, parseMoney, readAs, NO_STMT, LEDGER_EXPORT };
})(typeof window !== 'undefined' ? window : globalThis);
