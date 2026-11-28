// Run:  node ledger/test/scanstmt.test.mjs
// Unit tests for scanned-statement reading (ledger/app/scanstmt.js): merging page results, splitting several months,
// the bookkeeper's checks, mis-read row hints, check-picture fill-in, and the reader's loop (cancel / offline / retry).
// All data is made up (a "Sample Bank"); no real bank data.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
require('../app/scanstmt.js'); const X = globalThis.LedgerScanned;
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log('  FAIL', m); } else console.log('  ok  ', m); };
const row = (date, description, amount, type, checkNumber = '', unsure = false) => ({ date, description, amount, type, checkNumber, unsure });
const sumry = (o = {}) => Object.assign({ depositCount: '', depositTotal: '', debitCount: '', debitTotal: '', checkCount: '', checkTotal: '', feeCount: '', feeTotal: '' }, o);

// ---- January 2025: begin 1,000.00, end 1,340.25 ----
const JAN = [
  { pageType: 'summary', bankName: 'Sample Bank', accountKind: 'checking', accountLast4: '1234', periodStart: '01/01/2025', periodEnd: '01/31/2025', beginningBalance: '$1,000.00', endingBalance: '$1,340.25',
    summary: sumry({ depositCount: '2', depositTotal: '502.50', debitCount: '1', debitTotal: '50.25', checkCount: '1', checkTotal: '100.00', feeCount: '1', feeTotal: '12.00' }), rows: [], dailyBalances: [] },
  { pageType: 'transactions', bankName: 'Sample Bank', accountKind: 'checking', accountLast4: '1234', periodStart: 'January 1, 2025', periodEnd: 'January 31, 2025', beginningBalance: '', endingBalance: '', summary: sumry(),
    rows: [row('01/05', 'Payroll deposit', 500, 'deposit'), row('01/09', 'Check', 100, 'check', '1001'), row('01/12', 'Grocery Mart', 50.25, 'withdrawal')], dailyBalances: [] },
  { pageType: 'transactions', accountLast4: '1234', periodStart: '01/01/2025', periodEnd: '01/31/2025', summary: sumry(),
    rows: [row('01/20', 'Interest paid', 2.5, 'deposit'), row('01/25', 'Monthly service fee', 12, 'fee')],
    dailyBalances: [{ date: '01/05', balance: '1,500.00' }, { date: '01/09', balance: '1,400.00' }, { date: '01/12', balance: '1,349.75' }, { date: '01/20', balance: '1,352.25' }, { date: '01/25', balance: '1,340.25' }] },
];
// ---- February 2025: begin 1,340.25, end 1,425.15; the list of checks page is missing, only check pictures ----
const FEB = [
  { pageType: 'summary', bankName: 'Sample Bank', accountKind: 'checking', accountLast4: '1234', periodStart: '02/01/2025', periodEnd: '02/28/2025', beginningBalance: '1,340.25', endingBalance: '1,425.15',
    summary: sumry({ depositCount: '1', depositTotal: '200.00', debitCount: '1', debitTotal: '40.10', checkCount: '1', checkTotal: '75.00' }), rows: [] },
  { pageType: 'transactions', accountLast4: '1234', periodStart: '02/01/2025', periodEnd: '02/28/2025', summary: sumry(), rows: [row('02/03', 'Cash deposit', 200, 'deposit'), row('02/10', 'Hardware Store', 40.1, 'withdrawal')] },
  { pageType: 'check_images', accountLast4: '1234', periodStart: '02/01/2025', periodEnd: '02/28/2025', summary: sumry(), rows: [] },
];
const norm = list => list.map((p, i) => X.normalizePage(p, i + 1));
const clone = o => JSON.parse(JSON.stringify(o));
const levelOf = (pages, i = 0) => { const s = X.build(norm(pages), { today: '2025-03-05' }); const st = s[i]; st.v = X.validate(st); return st; };

console.log('parsing');
ok(X.num('$1,340.25') === 1340.25 && X.num('(12.00)', true) === -12 && X.num('12.00-', true) === -12 && X.num('12.00') === 12 && X.num('') === null && X.num('n/a') === null, 'money text');
{ const d = X.parseDate('Jan 5, 2025'), e = X.parseDate('01/05'), f = X.parseDate('2025-01-05'), g = X.parseDate('January 2025'), h = X.parseDate('13/45'), k = X.parseDate('5 Jan 2025');
  ok(d.y === 2025 && d.m === 1 && d.d === 5 && e.y === 0 && e.d === 5 && f.y === 2025 && g.d === 0 && g.y === 2025 && h === null && k.d === 5, 'dates in several shapes'); }
ok(X.looksScanned({ txns: [], text: 0, pages: 3 }) && !X.looksScanned({ txns: [], text: 5000, pages: 3 }) && !X.looksScanned({ txns: [1, 2, 3, 4], text: 10, pages: 1 }), 'picture-only detection');

console.log('one good month');
{ const st = levelOf(JAN);
  ok(st.rows.length === 5 && st.last4 === '1234' && st.periodEnd === '2025-01-31' && st.begin === 1000 && st.end === 1340.25, 'merged pages: rows, period, balances');
  ok(st.rows[0].date === '2025-01-05' && st.rows[1].amount === -100 && st.rows[1].payee === 'Check' && st.rows[1].checkNum === '1001', 'dates get the year; checks are money out');
  ok(st.v.level === 'pass' && st.v.checks.filter(c => c.state === 'fail').length === 0, 'validates: ' + st.v.level);
  ok(st.v.checks.find(c => c.key === 'daily').state === 'pass' && st.v.checks.find(c => c.key === 'deposits').state === 'pass' && st.v.checks.find(c => c.key === 'withdrawals').state === 'pass', 'daily balances, deposits and withdrawals all agree with the summary'); }

console.log('two months in one PDF are split');
{ const all = X.build(norm(JAN.concat(FEB)), { today: '2025-03-05' });
  ok(all.length === 2, 'two statements, got ' + all.length);
  ok(all[0].periodEnd === '2025-01-31' && all[1].periodEnd === '2025-02-28' && all[0].rows.length === 5 && all[1].rows.length === 2, 'rows go to the right month');
  ok(all[0].pages.join() === '1,2,3' && all[1].pages.join() === '4,5,6', 'page numbers kept');
  // one page reading the period a day off must NOT split
  const j = clone(JAN); j[2].periodEnd = '01/30/2025'; ok(X.build(norm(j), {}).length === 1, 'a slightly different period on one page does not split'); }
{ // a december statement that includes dates in december and january: year from the period end
  const p = [{ pageType: 'transactions', periodStart: '12/15/2024', periodEnd: '01/14/2025', summary: sumry(), rows: [row('12/20', 'A', 10, 'deposit'), row('01/03', 'B', 5, 'withdrawal')] }];
  const st = X.build(norm(p), {})[0]; ok(st.rows[0].date === '2024-12-20' && st.rows[1].date === '2025-01-03', 'a period over New Year gets the right years'); }
{ // two accounts, same month, one PDF
  const a = clone(JAN), b = clone(JAN).map(p => Object.assign(p, { accountLast4: '9876' }));
  const all = X.build(norm(a.concat(b)), {}); ok(all.length === 2 && all[0].last4 === '1234' && all[1].last4 === '9876', 'two accounts for the same month are separate statements'); }

console.log('check pictures fill the missing list of checks');
{ const st = levelOf(FEB, 0);
  ok(st.checkPages.join() === '3' && X.needsChecks(st), 'summary says 1 check, none in the rows, check pictures on page 3');
  ok(st.v.level === 'fail' && st.v.checks.find(c => c.key === 'withdrawals').state === 'fail' && /75\.00/.test(st.v.hints.join(' ')), 'without the checks it fails and says a 75.00 withdrawal may be missing');
  const n = X.addCheckRows(st, [{ n: '1002', amount: 75, date: '2025-02-14', payee: 'Sample Landlord' }, { n: '1002', amount: 75, date: '', payee: '' }, { n: '', amount: 5 }]);
  const v = X.validate(st);
  ok(n === 1 && st.rows.length === 3 && st.rows[2].checkNum === '1002' && st.rows[2].payee === 'CHECK 1002' && /Sample Landlord/.test(st.rows[2].memo), 'one check row added (duplicate and number-less skipped)');
  ok(v.level === 'pass', 'balances after the check rows are added: ' + v.level + ' ' + JSON.stringify(v.hints)); }

console.log('a misread digit is found and the fix is offered');
{ const bad = clone(JAN); bad[1].rows[2].amount = 56.25;   // 50.25 read as 56.25
  const st = levelOf(bad), v = st.v, i = st.rows.findIndex(r => r.amount === -56.25);
  ok(v.level === 'fail' && v.needsConfirm, 'does not balance → fail, needs confirmation');
  ok(v.checks.find(c => c.key === 'balance').state === 'fail' && Math.abs(v.diff - 6) < 0.001, 'off by 6.00');
  ok(v.suspects[i] && v.suspects[i].fix && v.suspects[i].fix.amount === -50.25, 'the 56.25 row is marked and 50.25 is suggested');
  ok(Object.keys(v.suspects).length === 1, 'only that row is marked (daily balances localize it), marked: ' + Object.keys(v.suspects).join()); }
{ // without the daily list the totals still point at the withdrawal rows
  const bad = clone(JAN); bad[2].dailyBalances = []; bad[1].rows[2].amount = 56.25;
  const st = levelOf(bad), v = st.v, i = st.rows.findIndex(r => r.amount === -56.25);
  ok(v.level === 'fail' && v.checks.find(c => c.key === 'withdrawals').state === 'fail' && v.checks.find(c => c.key === 'deposits').state === 'pass', 'withdrawals total fails, deposits total passes');
  ok(v.suspects[i] && v.suspects[i].fix.amount === -50.25, 'the same row is marked'); }
console.log('wrong direction');
{ const bad = clone(JAN); bad[1].rows[2].type = 'deposit';   // grocery read as a deposit
  const st = levelOf(bad), v = st.v, i = st.rows.findIndex(r => r.amount === 50.25);
  ok(v.level === 'fail' && v.suspects[i] && /withdrawal, not a deposit|deposit/.test(v.suspects[i].why.join(' ')) && v.suspects[i].fix.amount === -50.25, 'a withdrawal read as a deposit is marked with the fix'); }
console.log('a missing row');
{ const bad = clone(JAN); bad[2].rows = bad[2].rows.slice(0, 1);  // the fee row is gone
  const v = levelOf(bad).v; ok(v.level === 'fail' && /12\.00/.test(v.hints.join(' ')), 'missing 12.00 fee is named: ' + v.hints[0]); }
console.log('a misread daily balance is not blamed on the rows');
{ const bad = clone(JAN); bad[2].dailyBalances[2].balance = '1,349.95';
  const st = levelOf(bad), v = st.v; ok(/misread/.test(v.hints.join(' ')) && v.level === 'warn' && Object.keys(v.suspects).length === 0, 'level ' + v.level + ', hints: ' + v.hints.join(' | ')); }
console.log('no balances at all');
{ const p = clone(JAN); p[0].beginningBalance = ''; p[0].endingBalance = ''; p[0].summary = sumry(); p[2].dailyBalances = [];
  const v = levelOf(p).v; ok(v.level === 'unverified' && v.needsConfirm, 'nothing to check against → unverified, needs confirmation'); }
console.log('totals alone can verify');
{ const p = clone(JAN); p[0].beginningBalance = ''; p[0].endingBalance = ''; p[2].dailyBalances = []; const v = levelOf(p).v; ok(v.level === 'pass', 'deposit and withdrawal totals both match → pass (level ' + v.level + ')'); }
console.log('hard to read lines and bad dates are marked');
{ const p = clone(JAN); p[1].rows[0].unsure = true; p[1].rows[1].date = '13/40';
  const st = levelOf(p), v = st.v; ok(v.suspects[0] && v.suspects[1] && /could not be read/.test(v.suspects[1].why.join()), 'unsure line and unreadable date marked'); }
console.log('a page the AI could not read');
{ const pages = norm(JAN); pages[1] = { page: 2, failed: true, rows: [], daily: [] };
  const st = X.build(pages, {})[0]; const v = X.validate(st); ok(v.level === 'fail', 'missing page → fail'); }
console.log('duplicate check numbers');
{ const p = clone(JAN); p[1].rows.push(row('01/13', 'Check', 20, 'check', '1001')); const v = levelOf(p).v; ok(Object.values(v.suspects).some(s => /appears twice/.test(s.why.join())), 'the same check number twice is marked'); }
console.log('credit card');
{ const p = [{ pageType: 'summary', accountKind: 'credit_card', accountLast4: '5555', periodStart: '03/01/2025', periodEnd: '03/31/2025', beginningBalance: '500.00', endingBalance: '430.00', summary: sumry({ depositCount: '1', depositTotal: '200.00', debitCount: '2', debitTotal: '130.00' }),
    rows: [row('03/04', 'PAYMENT THANK YOU', 200, 'deposit'), row('03/09', 'Sample Gas', 40, 'withdrawal'), row('03/15', 'Sample Shop', 90, 'withdrawal')] }];
  const st = levelOf(p), v = st.v; ok(st.kind === 'credit' && v.level === 'pass', 'balance owed 500 - payments 200 + purchases 130 = 430: ' + v.level + ' ' + (v.hints[0] || '')); }
console.log('the reader loop');
{ const mk = (pages, o = {}) => Object.assign({ doc: { numPages: pages.length }, render: async p => 'img' + p, post: async (path, b) => pages[b.page - 1], onProgress() {}, today: '2025-03-05' }, o);
  const seen = []; const r = await X.read(mk(JAN.concat(FEB), { onProgress: i => seen.push(i.stage + i.page), readChecks: async pg => [{ n: '1002', amount: 75, date: '2025-02-14', payee: 'Sample Landlord' }] }));
  ok(r.statements.length === 2 && r.statements[0].validation.level === 'pass' && r.statements[1].validation.level === 'pass' && r.statements[1].checksAdded === 1, 'both months read and balanced (the second one with a check picture)');
  ok(seen.join() === 'page1,page2,page3,page4,page5,page6,checks6', 'progress reported page by page');
  let n = 0, c = false; try { await X.read(mk(JAN, { isCancelled: () => n++ >= 1 })); } catch (e) { c = e.cancelled; } ok(c, 'cancel stops the reader');
  let off = false; try { await X.read(mk(JAN, { post: async () => { throw new Error('The AI PC is not connected. Start Ledger Desk AI on your AI PC.'); } })); } catch (e) { off = e.offline; } ok(off, 'AI PC offline is reported as offline');
  let old = false; try { await X.read(mk(JAN, { post: async () => { throw new Error('This AI PC does not know /api/ai/statement-page. Update Ledger Desk AI.'); } })); } catch (e) { old = e.tooOld; } ok(old, 'an AI PC program that is too old is reported, not treated as a bad page');
  let calls = 0; const r2 = await X.read(mk(JAN, { post: async (path, b) => { if (b.page === 2 && calls++ === 0) throw new Error('The AI took too long to answer.'); return JAN[b.page - 1]; } })); ok(r2.statements[0].validation.level === 'pass' && calls === 2, 'a page that fails once is tried again');
  const r3 = await X.read(mk(JAN, { post: async (path, b) => { if (b.page === 2) throw new Error('bad'); return JAN[b.page - 1]; } })); ok(r3.failed.length === 1 && r3.statements[0].validation.level === 'fail' && r3.statements[0].warn.some(w => /Page 2/.test(w)), 'a page that never reads is reported and the statement fails'); }
console.log('finding check pictures on a scanned page');
{ // 3 white-gapped blocks stacked, the middle row has two side by side
  const w = 200, h = 300, g = new Uint8Array(w * h).fill(255); const fill = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * w + x] = 120; };
  fill(10, 10, 190, 80); fill(10, 110, 95, 180); fill(105, 110, 190, 180); fill(10, 210, 190, 280);
  const b = X.findPictureBoxes(g, w, h); ok(b.length === 4 && b[0].w === 180 && b[1].x === 10 && b[2].x === 105, 'four pictures found: ' + JSON.stringify(b.map(x => [x.x, x.y, x.w, x.h]))); }
console.log(fail ? fail + ' FAILED' : 'ALL OK'); process.exit(fail ? 1 : 0);
