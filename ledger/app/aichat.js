/* Ledger Desk AI Bookkeeper: drop any file (bank/card statements, PDF statements with checks, receipts, bills),
   the AI does the work and only asks about what it can't figure out. Every answer is applied right away and
   anything it did on its own can be undone. The AI runs on the site owner's AI computer. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer;
  if (!L || !SV || !L.viewState.ai) return;
  const { C, acts, afterRender, esc, money, usDate, toast, acc } = L;
  const ST = L.viewState.ai, S = () => L.S, H = () => ST.h || {}, H2 = () => ST.h2 || {};
  const BK = ST.bk = { msgs: [], q: [], cur: null, busy: '', auto: [], stats: { auto: 0, rules: 0, asked: 0, skipped: 0 } };
  const ready = () => ST.status && ST.status.ok && ST.status.hasText;
  const say = (html, who) => { BK.msgs.push({ n: ST.stamp(), who: who || 'a', html }); };
  const me = text => say(esc(text), 'q');
  const draw = () => { if (L.view === 'ai' && ST.isChat()) L.render(); };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const busy = t => { BK.busy = t; draw(); };
  // ---------------- stores: suggest the store from what was picked before for the same payee ----------------
  const storeOn = () => !!(L.stores && L.stores().length);
  function storeGuess(t) {
    const k = C.normPayee(t.payee), cnt = {};
    S().txns.forEach(y => { if (y === t || y.ignored || C.normPayee(y.payee) !== k) return; const st = L.storeOf(y); if (st) cnt[st] = (cnt[st] || 0) + 1; });
    const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : '';
  }
  ST.storeGuess = storeGuess;
  // what checkchat.js needs of this chat
  ST.kit = { say, me, draw, busy, plural, ready: () => ready(), next: () => next() };
  // a PDF being read for check pictures shows how far it is
  const pdfProgress = () => ({ set progress(v) { if (v) BK.busy = v; }, get progress() { return ''; } });
  const askChecks = list => (ST.addChecks ? ST.addChecks(list) : 0);
  const queuedIds = () => new Set(BK.q.concat(BK.cur ? [BK.cur] : []).flatMap(x => x.ids || (x.tid ? [x.tid] : [])));

  // ---------------- files in ----------------
  async function handleFiles(files) {
    files = Array.from(files || []); if (!files.length) return;
    if (BK.busy) { toast('One moment, still working on the last files.'); return; }
    BK.started = true; BK.onlyChecks = true;
    if (BK.cur) { BK.q.unshift(BK.cur); BK.cur = null; } // keep the open question for after these files
    me('📎 ' + files.map(f => f.name).join(', '));
    const kind = f => /\.(qbo|qfx|ofx)$/i.test(f.name) ? 'stmt' : /\.pdf$/i.test(f.name) || f.type === 'application/pdf' ? 'pdf'
      : /\.(heic|heif)$/i.test(f.name) ? 'heic' : /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name) ? 'img'
      : /\.csv$/i.test(f.name) ? 'csv' : /\.(xlsx|xls|iif|qbb|qbw|txt)$/i.test(f.name) ? 'qb' : 'other';
    const by = {}; files.forEach(f => (by[kind(f)] = by[kind(f)] || []).push(f));
    if (by.heic) say(`${esc(by.heic.map(f => f.name).join(', '))}: that's an iPhone HEIC photo, which browsers can't open. On the iPhone, go to Settings › Camera › Formats › <b>Most Compatible</b>, or send the photo as a screenshot, and drop it again.`);
    if (by.qb) say(`${esc(by.qb.map(f => f.name).join(', '))}: spreadsheets and QuickBooks files aren't bank statements. To bring over a whole QuickBooks company, use <b>Company &amp; Backup › Restore from QuickBooks</b>. For bank or card transactions, download the <b>QuickBooks Web Connect (.QBO)</b> file from the bank instead (see <b>Get statements</b> for where).`);
    if (by.csv && L.readFiles) say('CSV files are read on the Import page. I opened it for you: pick the account there.');
    if (by.other) say(`I can't read ${esc(by.other.map(f => f.name).join(', '))}. I can read bank and card statements (.QBO, .QFX, .OFX), PDF statements with check pictures, and pictures or PDFs of receipts, bills and invoices.`);
    if (!ready() && by.pdf && !by.img && !by.stmt && L.readFiles) { BK.busy = ''; L.go('import'); await L.readFiles(by.pdf.concat(by.csv || [])); return; } // no AI: PDF statements still import on their own
    if (!ready() && (by.pdf || by.img)) { say('The AI isn\'t ready right now, so I can\'t read PDFs or pictures. Try again when the AI computer is on.', 'err'); delete by.pdf; delete by.img; }
    // AI turned off for this company: statements still import on their own, nothing is sent for reading
    if ((by.pdf || by.img) && window.LedgerAI && !(await window.LedgerAI.ready())) {
      if (by.pdf && !by.img && !by.stmt && L.readFiles) { BK.busy = ''; L.go('import'); await L.readFiles(by.pdf.concat(by.csv || [])); return; }
      say('AI is turned off for this company, so I did not read the PDFs or pictures. Turn it on in <b>Company &amp; Backup</b>.', 'err'); delete by.pdf; delete by.img;
    }
    const csvLast = async () => { if (by.csv && L.readFiles) { L.go('import'); await L.readFiles(by.csv); } };   // a CSV is read on the Import page, after the other files here
    if (by.csv && !by.stmt && !by.pdf && !by.img) { BK.busy = ''; await csvLast(); return; }
    try {
      if (by.stmt) { const goOn = await statements(by.stmt); if (!goOn) { BK.later = { pdf: by.pdf || [], img: by.img || [] }; busy(''); next(); return; } }
      for (const f of by.pdf || []) await pdfFile(f);
      for (const f of by.img || []) await picture(f, await H().shrink(f), f.name, files.length === 1);
    } catch (e) { say('Something went wrong: ' + esc(e.message), 'err'); }
    busy('');
    if (BK.onlyChecks && !by.stmt && (by.pdf || by.img)) { next(); await csvLast(); return; }   // pictures of checks: go on with the checks
    if (by.stmt || L.live().some(L.isUncat)) { await sortWaiting(true); busy(''); }
    next();
    await csvLast();
  }

  // bank and card statements (.QBO/.QFX/.OFX), for any company
  let pendingRoutes = 0;
  async function statements(files) {
    busy('Reading the statement files…');
    const routed = await L.stmtFiles(files);
    routed.filter(r => r.error).forEach(r => say(`${esc(r.fileName)}: I couldn't read it (${esc(r.error)}). Download it again from the bank as QuickBooks (.QBO).`, 'err'));
    const ok = routed.filter(r => !r.error && r.n);
    if (!ok.length) { if (!routed.some(r => r.error)) say('Those files have no transactions in them. Try downloading a longer date range, like "year to date".'); return true; }
    const unknown = ok.filter(r => !r.known);
    if (unknown.length) {
      pendingRoutes = unknown.length;
      unknown.forEach(r => BK.q.unshift({ type: 'route', r }));
      say(`${plural(unknown.length, 'account')} ${unknown.length === 1 ? 'is' : 'are'} new to me. Tell me which company ${unknown.length === 1 ? 'it belongs' : 'each belongs'} to and I'll bring ${unknown.length === 1 ? 'it' : 'them'} in.`);
      return false; // continues in importNow() after the answers
    }
    return importNow();
  }
  async function importNow() {
    busy('Bringing in the transactions…');
    const res = await L.stmtImport();
    if (res === null) { say('Some of these are for another company. I\'m moving over to it now; you\'ll see the results there.'); return false; }
    res.forEach(r => say(r.error ? `${esc(r.account)}: ${esc(r.error)}` : `<b>${esc(r.account)}</b>${r.newAccount ? ' (new account)' : ''}: ${plural(r.n, 'new transaction')}${r.auto ? ', ' + r.auto + ' sorted by your rules and past choices' : ''}${r.matched ? ', ' + plural(r.matched, 'card payment') + ' matched' : ''}.` +
      (r.stmtBalance != null ? (Math.abs(r.balance - r.stmtBalance) < 0.01 ? ` Balance <b>${money(r.balance)}</b> <span class="pos">✓ matches the bank</span>.` : ` <span class="neg">Balance ${money(r.balance)} doesn't match the bank's ${money(r.stmtBalance)} on ${usDate(r.stmtDate)}.</span> Something is missing or doubled. Download "year to date" and drop it again.`) : ''), r.error ? 'err' : 'a'));
    return true;
  }

  // PDFs: check pictures in a bank statement, or a bill/invoice that came as a PDF
  // A PDF bank or card statement: read its transactions (checked against the statement's own balances), then its check pictures
  let PJ = null;
  const pdfLib = async () => { if (!PJ) { PJ = await import(new URL('vendor/pdf.min.js', document.baseURI).href); PJ.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', document.baseURI).href; } return PJ; };
  async function pdfStatement(f) {
    if (!window.LedgerPdfStatement) return false;
    let r; try { r = await window.LedgerPdfStatement.readStatement(f, await pdfLib()); } catch (e) { return false; }
    if (!r || r.txns.length < 2 || (r.begin == null && r.end == null && r.txns.length < 5)) return false;
    const want = r.kind === 'credit' ? isCard : isBank;
    let acct = BK.forceAcct ? acc(BK.forceAcct) : null;
    if (!acct && r.last4) acct = S().accounts.find(a => want(a) && !a.archived && (String(a.ofxId || '').replace(/\D/g, '').endsWith(r.last4) || a.name.includes(r.last4)));
    let elsewhere = '';
    if (!acct && r.last4 && SV.companies) { const co = SV.companies().find(c => c.file !== SV.current().file && (c.ofxIds || []).some(id => String(id).replace(/\D/g, '').endsWith(r.last4))); if (co) elsewhere = co.plainName || co.name; }
    { let at = 0; BK.q.forEach((y, i) => { if (y.type === 'route' || y.type === 'pdfstmt') at = i + 1; }); BK.q.splice(at, 0, { type: 'pdfstmt', r, f, acct: acct ? acct.id : '', elsewhere }); }
    return true;
  }
  async function importPdfStatement(x, acctId, newName) {
    const r = x.r, a = acctId ? acc(acctId) : null;
    const txns = r.txns.map((t, i) => ({ date: t.date, payee: t.payee, memo: t.memo || '', amount: t.amount, fitid: 'pdf:' + t.date + ':' + t.amount.toFixed(2) + ':' + (t.checkNum || t.payee).slice(0, 24) + ':' + i, checkNum: t.checkNum || '' }));
    const st = { source: 'pdf', kind: r.kind, acctId: a && a.ofxId ? a.ofxId : 'pdf-' + (r.bankName || 'bank').toLowerCase().replace(/\W+/g, '') + '-' + (r.last4 || 'x'), org: r.bankName, txns, fileName: x.f.name,
      target: a ? a.id : 'new', newName: newName || ((r.bankName ? r.bankName.replace(/\b\w/g, c => c.toUpperCase()) + ' ' : '') + (r.kind === 'credit' ? 'Credit Card' : 'Checking') + (r.last4 ? ' •' + r.last4 : '')),
      ledgerBalance: r.end, ledgerDate: r.periodEnd || r.to };
    st.setOpening = !a && r.end != null; st.balInput = r.end == null ? null : (r.kind === 'credit' ? Math.abs(r.end) : r.end);
    const res = L.doImport(st);
    if (L.smartCategorizeExisting) L.smartCategorizeExisting();
    L.save(); L.updateBadge();
    return res;
  }

  async function pdfFile(f) {
    busy('Reading ' + f.name + '…');
    // months that are in the books already, with checks waiting for a picture: the pictures only, nothing is offered to import
    if (window.LedgerCheckPics && await window.LedgerCheckPics.isForWaiting(f)) { busy(''); await window.LedgerCheckPics.add([f], 'chat'); return; }
    if (await pdfStatement(f)) { BK.onlyChecks = false; return; }
    const P = pdfProgress(); await H2().readPdf(f, P);
    if (P.items && P.items.length) {
      const inBooks = P.items.filter(x => x.tid && !x.done), missing = P.items.filter(x => !x.tid);
      const asked = askChecks(inBooks), had = inBooks.length - asked;
      say(`${esc(f.name)}: I found ${plural(P.items.length, 'check')} you wrote.${had ? ` ${plural(had, 'check')} already ${had === 1 ? 'has' : 'have'} a category, so I only kept the picture with ${had === 1 ? 'it' : 'them'}.` : ''}${asked ? ' I\'ll show you each one. Tell me what it was for.' : ''}`);
      if (missing.length) say(`${missing.length === 1 ? 'Check' : 'Checks'} ${missing.map(x => '#' + esc(x.n || '?')).join(', ')} ${missing.length === 1 ? 'isn\'t' : 'aren\'t'} in your books yet. Drop the bank's .QBO file for that month first, then this PDF again.`);
      return;
    }
    if (P.deposits) { say(`${esc(f.name)}: this statement only has deposit slips and deposited checks, no checks you wrote. Nothing to do. For the transactions themselves, use the bank's .QBO file.`); return; }
    if (/couldn't read/i.test(P.note || '')) { say(esc(f.name) + ': ' + esc(P.note), 'err'); return; }
    BK.onlyChecks = false;
    // no check pictures: treat it as a bill, invoice or receipt
    busy('Reading ' + f.name + ' as a bill or receipt…');
    const pg = await H2().pdfPageImage(f);
    if (/statement|beginning balance|ending balance|account summary/i.test(pg.text) && pg.pages > 1) {
      say(`${esc(f.name)} looks like a bank statement without check pictures. I can't take transactions out of a PDF reliably. Drop the bank's <b>QuickBooks (.QBO)</b> file instead (see <b>Get statements</b>).`); return;
    }
    await picture(null, pg.img, f.name);
  }

  // receipts, bills, invoices (a picture, or the first page of a PDF)
  async function picture(file, img, name, only) {
    if (file && ST.checkPicture && await ST.checkPicture(img, name, only)) return;
    BK.onlyChecks = false;
    busy('Reading ' + name + '…');
    let d;
    try { d = await SV.post('/api/ai/document', { image: img, categories: H().expenseNames() }); }
    catch (e) { say(esc(name) + ': the AI couldn\'t read it (' + esc(e.message) + ').', 'err'); return; }
    if (!d.total && !d.vendor) { say(esc(name) + ': I couldn\'t make out a vendor or a total. Try a sharper, straight-on photo.'); return; }
    const RC = window.LedgerReceipts;   // a receipt it is sure about is filed by itself, like on the scan page (receipts.js)
    if (RC && ['receipt', 'other', 'bill', 'invoice'].includes(d.kind)) {
      let r = null; try { r = await RC.chat(d, img); } catch (e) { say(esc(name) + ': ' + esc(e.message), 'err'); return; }
      if (r && r.filed) { say(`${esc(name)}: <b>${esc(d.vendor)}</b>, <b>${money(d.total)}</b>. ${r.filed === 'attach' ? 'I put it on this charge' : 'I saved it as a new expense'}: ${usDate(r.t.date)} · ${esc(r.t.payee)} · ${esc((acc(r.t.accountId) || {}).name || '')}${r.cat ? ' · <b>' + esc(r.cat) + '</b>' + (r.how ? ' (' + esc(r.how) + ')' : '') : '. I don\'t know the category yet'}. The picture is attached.`); return; }
      if (r && r.ask && !H().docMatches(d).length) { BK.receipts = BK.receipts || []; BK.receipts.push({ d, img, plan: r.ask }); say(`${esc(name)}: a receipt from <b>${esc(d.vendor || '?')}</b> for <b>${d.total ? money(d.total) : '?'}</b>. ${esc(r.ask.why)} <button type="button" class="btn sm" data-act="bkReceipt" data-i="${BK.receipts.length - 1}">Finish it</button>`); return; }
    }
    const matches = H().docMatches(d);
    const kind = { receipt: 'receipt', bill: 'bill', invoice: 'invoice', check: 'check', other: 'document' }[d.kind] || 'document';
    if (!matches.length) { say(`${esc(name)}: a ${kind} from <b>${esc(d.vendor || '?')}</b> for <b>${d.total ? money(d.total) : '?'}</b>${d.date ? ' on ' + usDate(d.date) : ''}. I don't see that charge in your books yet. Drop the bank or card statement it's on first, then this ${kind} again.`); return; }
    const sug = S().accounts.find(a => a.name === d.category && !a.archived);
    BK.q.push({ type: 'doc', d, img, name, kind, matches: matches.map(t => t.id), tid: matches[0].id, cat: sug ? sug.id : '' });
  }

  // ---------------- credit card payments ----------------
  // Paying a card from the bank moves money between the business's own accounts: it's never income, an expense or an owner's draw.
  // The rules live in cardpay.js (they also run by themselves after imports); here they are told in the chat.
  const CP = window.LedgerCardPay;
  const accOf = t => acc(t.accountId) || {};
  const isCard = CP.isCard, isBank = CP.isBank;
  const isCardPay = t => CP.isCardPay(t, accOf(t));
  ST.isCardPay = isCardPay;
  const wrongPlace = t => { const c = acc(t.categoryId); return c && !L.isUncat(t) && (c.type === 'equity' || c.type === 'income' || c.type === 'expense') && c.sys !== 'deposits'; };
  // Fixes card payments filed as income/expense/draw, matches both sides, and queues a question for the rest.
  function fixCardPayments() {
    const s = S(), no = s.cardPayNo || {};
    let moved = 0;
    L.live().filter(t => !t.transferWith && !t.personalCard && !t.cardAuto && !no[t.id] && isCardPay(t) && wrongPlace(t)).forEach(t => { const was = acc(t.categoryId); t.categoryId = L.defaultCat(t); t.why = 'Card payment: was under ' + was.name; delete t.aiCat; moved++; });
    const before = L.live().filter(t => t.transferWith).length;
    const filedBefore = L.live().filter(t => t.cardAuto && t.cardAuto.how !== 'matched').length;
    L.matchTransfers();
    const matched = Math.max(0, L.live().filter(t => t.transferWith).length - before);
    const remembered = Math.max(0, L.live().filter(t => t.cardAuto && t.cardAuto.how !== 'matched').length - filedBefore);
    if (moved || matched || remembered) { L.save(); L.updateBadge(); }
    const queued = new Set(BK.q.filter(x => x.type === 'cardpay').flatMap(x => x.ids));
    // one question for each bank and card company (the ones left with "Not sure yet" too: the chat asks again)
    const qs = CP.groups(S(), true).map(g => ({ type: 'cardpay', key: g.key, acct: g.acct, ids: g.ids.filter(id => !queued.has(id)) })).filter(x => x.ids.length);
    { let at = 0; const checks = BK.cur && BK.cur.type === 'check'; BK.q.forEach((y, i) => { if (y.type === 'route' || y.type === 'pdfstmt' || (checks && y.type === 'check')) at = i + 1; }); BK.q.splice(at, 0, ...qs); }   // not in the middle of the checks
    if (moved) say(`I found ${plural(moved, 'credit card payment')} filed as income, an expense or Owner's Draw. Paying a card from your bank just moves money between your own accounts, so it isn't income or a draw. I took ${moved === 1 ? 'it' : 'them'} out of there${matched ? ' and matched ' + plural(matched, 'payment') + ' with the bank side' : ''}.`);
    else if (matched) say(`I matched ${plural(matched, 'credit card payment')} with the bank side.`);
    if (remembered) say(`${plural(remembered, 'card payment')} filed the way you told me before.`);
    return qs.length;
  }

  // ---------------- sort what's waiting ----------------
  async function sortWaiting(fromFiles) {
    const h = H(); if (!h.candidates) return;
    if (!ready()) { say('The AI isn\'t ready right now, so I can\'t sort. Try again when the AI computer is on.', 'err'); return; }
    if (window.LedgerAI && !(await window.LedgerAI.ready(fromFiles))) { if (!fromFiles) say(window.LedgerAI.OFF, 'err'); return; }
    const own = window.LedgerDoBooks && window.LedgerDoBooks.autoMode();   // "sort new transactions by myself" (autobooks.js)
    if (own === true && fromFiles) { say('I\'m sorting these by myself now, and will only ask when I\'m not sure.'); return; }
    fixCardPayments();
    const rulesN = L.applyRulesToUncat ? L.applyRulesToUncat() : 0; if (rulesN) { L.save(); BK.stats.rules += rulesN; }
    const skip = queuedIds(), all = h.candidates().filter(t => !skip.has(t.id));
    // the bank gives no name on a check: never one question for all of them, and never the AI's guess. One at a time, after the rest.
    const checks = ST.checksWaiting ? new Set(ST.checksWaiting().map(t => t.id)) : new Set(), list = all.filter(t => !checks.has(t.id)).slice(0, 300);
    // checks with a picture come one by one; the ones without are one card that asks for the statements (checkchat.js)
    const CK = window.LedgerCheckPics, blind = t => !!CK && !CK.noPics && CK.needs(t);
    const askTheChecks = () => {
      const c = all.filter(t => checks.has(t.id)); c.sort((a, b) => a.amount - b.amount).filter(t => !blind(t)).forEach(t => BK.q.push(ST.checkItem(t)));
      if (c.some(blind) && !BK.q.concat(BK.cur || []).some(x => x.type === 'checkpics')) BK.q.push({ type: 'checkpics' });
      return c.length;
    };
    if (!list.length && checks.size && askTheChecks()) { say(`${rulesN ? 'Sorted ' + plural(rulesN, 'transaction') + ' with your Bank Rules. ' : ''}Only checks are left.${all.some(t => checks.has(t.id) && !blind(t)) ? ' Tell me what each one was for.' : ''}`); return; }
    if (!list.length) { if (rulesN) say(`Sorted ${plural(rulesN, 'transaction')} with your Bank Rules.`); else if (!fromFiles) say('Nothing is waiting for a category. 👍'); return; }
    const cats = h.categoryList(), byName = {}; cats.forEach(c => { if (!byName[c.name]) byName[c.name] = c.id; });
    const res = {};
    for (let i = 0; i < list.length; i += 20) {
      const batch = list.slice(i, i + 20);
      busy('Sorting ' + (i + 1) + '–' + (i + batch.length) + ' of ' + list.length + '…');
      try {
        const r = await SV.post('/api/ai/categorize', { business: S().company, notes: H().notesFor ? H().notesFor() : S().aiNotes || '', categories: cats.map(c => ({ name: c.name, type: c.type })), rules: h.rulesForAI(), examples: h.examples(),
          txns: batch.map(t => { const a = acc(t.accountId) || {}; return { id: t.id, date: t.date, payee: t.payee, memo: t.memo || '', amount: t.amount, account: a.name, accountKind: a.detail === 'credit' ? 'credit card' : a.detail === 'loan' ? 'loan' : 'bank', bankDeposit: L.isBankDeposit(t) }; }) });
        r.results.forEach(x => { const t = S().txns.find(y => y.id === x.id), id = byName[x.category]; if (t && id && L.allowedCat(t, id)) res[t.id] = { id, conf: x.confidence, reason: x.reason }; });
      } catch (e) { busy(''); say('The AI stopped: ' + esc(e.message), 'err'); return; }
    }
    // sure → done now (can be undone); not sure → one question per payee
    const run = Date.now(); let autoN = 0;
    list.forEach(t => {
      const r = res[t.id]; if (!r || r.conf !== 'high' || BK.noAuto || own !== undefined) return;   // the AI's word alone never files for a person who has chosen
      BK.auto.push({ id: t.id, prev: t.categoryId, run });
      t.categoryId = r.id; t.why = 'Sorted by the AI Bookkeeper: ' + r.reason; h.logResult(t, r.id, r.id); autoN++;
      if (storeOn() && !L.storeOf(t)) { const sg = storeGuess(t); if (sg) { t.store = sg; t.why += ' · store ' + L.storeName(sg) + ', same as before'; } }
    });
    const groups = {};
    list.filter(t => L.isUncat(t)).forEach(t => {
      const k = C.normPayee(t.payee) + '|' + (t.amount < 0 ? 'o' : 'i'), g = groups[k] || (groups[k] = { type: 'group', key: k, ids: [], payee: t.payee, sign: t.amount < 0 ? 'o' : 'i', total: 0, dates: [], accts: new Set(), votes: {} });
      g.ids.push(t.id); g.total += t.amount; g.dates.push(t.date); g.accts.add((acc(t.accountId) || {}).name || '');
      const r = res[t.id]; if (r) { const v = g.votes[r.id] || (g.votes[r.id] = { n: 0, r }); v.n++; }
    });
    const gl = Object.values(groups).map(g => { const best = Object.values(g.votes).sort((a, b) => b.n - a.n)[0]; g.ai = best ? best.r.id : ''; g.cat = g.ai; g.reason = best ? best.r.reason : ''; g.conf = best ? best.r.conf : ''; g.accts = Array.from(g.accts).filter(Boolean); g.dates.sort(); return g; })
      .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
    gl.forEach(g => BK.q.push(g));
    const nChecks = askTheChecks();
    L.save(); L.updateBadge();
    const parts = [];
    if (rulesN) parts.push(plural(rulesN, 'transaction') + ' by your Bank Rules');
    if (autoN) parts.push(plural(autoN, 'transaction') + ' I was sure about');
    say((parts.length ? 'I sorted ' + parts.join(' and ') + '. ' : '') + (gl.length ? `I have ${plural(gl.length, 'question')} about the rest${gl.length > 1 ? ', biggest first' : ''}.` : nChecks ? '' : 'That\'s everything.') + (nChecks ? ` ${gl.length ? 'After that' : 'Now'}, ${plural(nChecks, 'check')}.` : '') + (autoN ? ' <button class="link" data-act="bkShowAuto">See what I sorted</button>' : ''));
    BK.stats.auto += autoN;
  }

  // ---------------- questions ----------------
  function next() {
    const waits = CP.waiter(S());
    do BK.cur = BK.q.shift() || null;
    while (BK.cur && BK.cur.type === 'cardpay' && !BK.cur.ids.some(id => { const t = S().txns.find(y => y.id === id); return t && waits(t); }) || BK.cur && BK.cur.type === 'check' && !S().txns.some(t => t.id === BK.cur.tid && L.isUncat(t))
      || BK.cur && BK.cur.type === 'checkpics' && !(window.LedgerCheckPics && (window.LedgerCheckPics.state || ST.checksWaiting().some(window.LedgerCheckPics.needs))));
    if (BK.cur) BK.curN = ST.stamp();
    if (!BK.cur && BK.started) finish();
    draw();
  }
  // the lines of the open question were filed another way (chatlist.js): go on to the next one
  ST.bkDropDone = () => { const x = BK.cur; if (x && (x.type === 'group' || x.type === 'check') && !(x.ids || [x.tid]).some(id => S().txns.some(t => t.id === id && L.isUncat(t)))) next(); };
  function finish() {
    BK.started = false;
    const left = L.live().filter(L.isUncat).length;
    say(`All done ✅${BK.stats.asked ? ' Thanks for the ' + plural(BK.stats.asked, 'answer') + '.' : ''}${left ? ` ${plural(left, 'transaction')} still ${left === 1 ? 'needs' : 'need'} a category${BK.stats.skipped ? ' (the ones you skipped)' : ''}.` : ' Everything is categorized.'}` +
      ` <button class="link" data-act="bkMonth">Check the month</button>${BK.auto.length ? ' · <button class="link" data-act="bkUndo">Undo what I sorted on my own</button>' : ''}`);
    BK.stats = { auto: 0, rules: 0, asked: 0, skipped: 0 };
  }
  const catSel = (cat, t, attrs) => `<select class="cat" data-bk-cat ${attrs || ''}><option value="">Choose a category…</option>${L.catOptions(cat || '', t.accountId, L.isBankDeposit(t))}</select>`;
  function card(x) {
    if (x.type === 'pdfstmt') {
      const r = x.r, inn = r.txns.filter(t => t.amount > 0).reduce((a, t) => a + t.amount, 0), out = -r.txns.filter(t => t.amount < 0).reduce((a, t) => a + t.amount, 0);
      const opts = S().accounts.filter(a => !a.archived && (r.kind === 'credit' ? isCard(a) : isBank(a)));
      const name = (r.bankName || 'Statement') + (r.last4 ? ' •' + r.last4 : '');
      const check = r.ok ? `<span class="pos">✓ It adds up:</span> ${r.kind === 'credit' ? 'previous balance' : 'beginning balance'} ${money(r.begin)} ${r.kind === 'credit' ? '+ charges ' + money(out) + ' − payments/credits ' + money(inn) : '+ deposits ' + money(inn) + ' − withdrawals ' + money(out)} = ${r.kind === 'credit' ? 'new' : 'ending'} balance ${money(r.end)}, same as the statement.`
        : r.diff != null ? `<span class="neg">⚠️ It's off by ${money(Math.abs(r.diff))}</span> compared with the statement's balances, so I may have missed or misread a line. Click "Show them" and compare with the PDF before bringing them in.` : `<span class="neg">⚠️ I couldn't find the beginning and ending balance on this statement to double-check.</span> Look them over first.`;
      return `<b>${esc(x.f.name)}</b>: a ${r.kind === 'credit' ? 'credit card' : 'bank'} statement from <b>${esc(name)}</b>, ${usDate(r.from)} – ${usDate(r.to)}. I read <b>${plural(r.txns.length, 'transaction')}</b>.<div style="margin-top:6px">${check}</div>
        ${x.elsewhere ? `<div class="small" style="margin-top:6px">This account belongs to <b>${esc(x.elsewhere)}</b>. Switch to that company (top left) and drop the PDF there instead.</div>` : ''}
        <div class="bk-btns" style="margin-top:8px"><span class="small">Put them in</span><select id="bkStAcct">${opts.map(a => `<option value="${a.id}"${a.id === x.acct ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}<option value="new"${x.acct ? '' : ' selected'}>A new account: ${esc(name.replace('Statement', r.kind === 'credit' ? 'Credit Card' : 'Checking'))}</option></select>
        <button class="btn sm primary" data-act="bkStImport">Bring them in</button><button class="btn sm" data-act="bkStShow">Show them</button><button class="btn sm" data-act="bkSkip">Skip</button></div>
        <div class="small muted" style="margin-top:4px">Anything already in that account (from this PDF or the bank's QBO file) is skipped, so nothing is doubled.</div>`;
    }
    if (x.type === 'cardpay') {
      const g = CP.describe(S(), x.ids); if (!g) return '';
      const a = acc(g.acct) || {}, card = isCard(a), TL = window.ledgerTxnList;
      const span = usDate(g.dates[0]) + (g.ids.length > 1 ? ' – ' + usDate(g.dates[g.dates.length - 1]) : '');
      const ids = new Set(g.ids), lines = TL ? TL(S().txns.filter(t => ids.has(t.id)), { key: g.key, ticks: true }) : '';
      const off = TL && !TL.ticked(g.key, g.ids).length ? ' disabled' : '';
      const btn = (to, label, primary) => `<button class="btn sm${primary ? ' primary' : ''}" data-act="bkCardFrom" data-to="${esc(to)}" data-tlneed="${esc(g.key)}"${off}>${esc(label)}</button>`;
      const skip = '<button class="btn sm" data-act="bkSkip">Not sure yet</button>';
      if (card) {
        const banks = S().accounts.filter(o => !o.archived && o.id !== a.id && isBank(o));
        return `<b>${plural(g.ids.length, 'payment')} to ${esc(a.name)}</b> · ${money(g.total)} total · ${span}<div style="margin-top:6px">These are payments to the credit card from a bank account, not income and not an owner's draw. <b>Which bank account did you pay ${esc(a.name)} from?</b> I'll remember it for next time.</div>${lines}
          <div class="bk-btns">${banks.map(o => btn(o.id, o.name, true)).join('') || '<span class="small muted">No bank accounts in this company yet. Import the bank statement and I\'ll match them.</span>'}${skip}</div>`;
      }
      const c = CP.choices(S(), g);
      return `<b>${esc(CP.title(S(), g))}</b> · ${money(g.total)} total · ${span}<div style="margin-top:6px">${esc(CP.why(S(), g))}</div>${lines}
        <div class="bk-btns">${c.list.map((o, i) => btn(o.id, o.label, !i)).join('')}${skip}</div>${c.warn ? `<div class="small neg" style="margin-top:4px">${esc(c.warn)}</div>` : ''}
        <div class="small muted" style="margin-top:4px">It is not an expense: the purchases on the card already are.</div>`;
    }
    if (x.type === 'route') {
      const r = x.r, cos = L.stmtCompanies();
      return `<b>${esc(r.newName)}</b> (${plural(r.n, 'transaction')}, ${usDate(r.from)} – ${usDate(r.to)}, file ${esc(r.fileName)}) is new to me. Which company is it for?
        <div class="bk-btns">${cos.map(c => `<button class="btn sm" data-act="bkRoute" data-co="${esc(c.file)}">${esc(c.name)}</button>`).join('')}<button class="btn sm" data-act="bkRouteSkip">Leave it out</button></div>`;
    }
    if (x.type === 'group') {
      const t = S().txns.find(y => y.id === x.ids[0]); if (!t) return '';
      const c = acc(x.cat) || (x.said && x.newCat ? { name: x.newCat.name + ' (a new category)' } : null), many = x.ids.length > 1, span = x.dates[0] === x.dates[x.dates.length - 1] ? usDate(x.dates[0]) : usDate(x.dates[0]) + ' – ' + usDate(x.dates[x.dates.length - 1]);
      const what = `<b>${esc(t.payee)}</b>${t.memo ? ' <span class="muted">(' + esc(t.memo.slice(0, 60)) + ')</span>' : ''} · ${many ? x.ids.length + ' ' + (x.sign === 'o' ? 'charges' : 'deposits') + ', ' + money(Math.abs(x.total)) + ' total' : money(x.total)} · ${span} · ${esc(x.accts.join(', '))}`;
      const q = x.said ? `Got it. That goes under <b>${c ? esc(c.name) : '?'}</b>. Right?` : c ? `My guess is <b>${esc(c.name)}</b>${x.reason ? ': ' + esc(x.reason) : ''}. Is that right?` : `What ${many ? 'are these' : 'is this'}?`;
      const big = x.sign === 'o' && Math.abs(x.total) / x.ids.length >= 2500 ? `<div class="small" style="margin-top:6px;background:var(--warn-soft);padding:6px 8px;border-radius:6px">💡 Tax tip: if this was one item over $2,500 (furniture, TVs, appliances, HVAC, a roof), it's usually a fixed asset, not a repair or supply. It can often still be written off this year with bonus depreciation. Tell me in your words ("new TVs for the rooms") and I'll put it in the right place, or flag it for your accountant.</div>` : '';
      const noStore = storeOn() ? x.ids.map(id => S().txns.find(y => y.id === id)).filter(y => y && !L.storeOf(y)) : [];
      if (noStore.length && x.store == null) x.store = storeGuess(t);
      const storeRow = noStore.length ? `<div class="bk-btns"><span class="small">Store</span><select id="bkStore"><option value="">No store</option>${L.stores().map(o => `<option value="${o.id}"${o.id === x.store ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select><span class="small muted">${x.store ? 'Same store as before for this payee.' : 'Which store was this for?'}</span></div>` : '';
      const g = window.LedgerPayee && window.LedgerPayee.gov(t.payee);
      const who = g ? `<div style="margin-top:6px"><b>${esc(g.agency)}.</b> ${x.sign === 'o' ? esc(g.what) + '.' + (g.kind === 'tax' && !c ? ' Which tax was this?' : '') : 'Money received from it.'}</div>` : '';
      const mine = new Set(x.ids), shown = window.ledgerTxnList ? window.ledgerTxnList(S().txns.filter(y => mine.has(y.id) && L.isUncat(y)), { key: 'chat:' + x.key }) : '';
      return `${what}${who}${big}${shown}<div style="margin-top:6px">${q}</div>${storeRow}
        <div class="bk-btns">${c ? `<button class="btn sm primary" data-act="bkYes">Yes</button>` : ''}${catSel(c ? '' : '', t)}<button class="btn sm" data-act="bkPick">Use this</button><button class="btn sm" data-act="bkSkip">Skip for now</button></div>
        <div class="small muted" style="margin-top:6px">Or tell me in your words in the box below, e.g. "towels for the rooms".</div>
        ${/^(check|chk|deposit|withdrawal|atm|transfer|online transfer|mobile deposit|pos|debit|ach)\b/i.test(t.payee) ? '' : `<label class="small" style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" id="bkRule"${many ? ' checked' : ''}> Do this every time for ${esc(L.suggestMatch(t.payee))} (make a Bank Rule)</label>`}`;
    }
    if (x.type === 'check') return ST.checkCard ? ST.checkCard(x) : '';   // checkchat.js
    if (x.type === 'checkpics') return ST.picsCard ? ST.picsCard() : '';
    if (x.type === 'doc') {
      const d = x.d, ts = x.matches.map(id => S().txns.find(y => y.id === id)).filter(Boolean); if (!ts.length) return '';
      return `<div class="bk-pic"><img src="${x.img}" alt="${esc(x.name)}"></div>
        ${esc(x.name)}: a ${x.kind} from <b>${esc(d.vendor || '?')}</b> for <b>${d.total ? money(d.total) : '?'}</b>${d.date ? ' on ' + usDate(d.date) : ''}${d.tax ? ' (tax ' + money(d.tax) + ')' : ''}.
        <div style="margin-top:6px">${ts.length === 1 ? 'It matches this charge:' : 'Which charge is it?'}</div>
        <div class="bk-btns"><select id="bkMatch">${ts.map(t => `<option value="${t.id}">${usDate(t.date)} · ${esc(t.payee)} · ${money(t.amount)} · ${esc((acc(t.accountId) || {}).name || '')}</option>`).join('')}</select></div>
        <div class="bk-btns"><input type="text" id="bkPayee" value="${esc(x.typed != null ? x.typed : d.vendor || '')}" aria-label="Vendor" placeholder="Vendor" style="width:200px">${catSel(x.cat, ts[0])}<button class="btn sm primary" data-act="bkDoc">Yes, save it</button><button class="btn sm" data-act="bkSkip">Skip</button></div>`;
    }
    return '';
  }

  const curSel = () => { const s = document.querySelector('#bkCard [data-bk-cat]'); return s ? s.value : ''; };
  function applyGroup(g, cat, how) {
    const h = H(); let n = 0;
    const ss = document.querySelector('#bkStore'), store = ss ? ss.value : '';
    g.ids.forEach(id => { const t = S().txns.find(y => y.id === id); if (!t || !L.isUncat(t) || !L.allowedCat(t, cat)) return; t.categoryId = cat; t.why = how; if (store && !L.storeOf(t)) t.store = store; if (g.ai) h.logResult(t, g.ai, cat); n++; });
    const rb = document.querySelector('#bkRule');
    if (rb && rb.checked && n) {
      const t = S().txns.find(y => y.id === g.ids[0]), match = L.suggestMatch(t.payee);
      if (!S().rules.some(r => r.match.toLowerCase() === match.toLowerCase() && r.categoryId === cat)) { const nr = { id: L.uid(), match, sign: g.sign === 'o' ? 'out' : 'in', categoryId: cat, rename: '' }; if (store) nr.store = store; S().rules.push(nr); }
    }
    L.save(); L.updateBadge(); BK.stats.asked++;
    if (n && window.LedgerAutoBooks) window.LedgerAutoBooks.learn(g.ids);
    return n;
  }
  acts.bkReceipt = b => { const x = (BK.receipts || [])[Number(b.dataset.i)]; if (x && window.LedgerReceipts) window.LedgerReceipts.finishOnPage(x.d, x.img, x.plan); else toast('That picture is no longer here. Add it again.'); };
  acts.bkYes = () => { const g = BK.cur; if (!g.cat && g.newCat) { g.cat = L.uid(); S().accounts.push({ id: g.cat, name: g.newCat.name, type: g.newCat.type, detail: 'other', sys: '' }); } me('Yes, ' + acc(g.cat).name); const n = applyGroup(g, g.cat, g.said ? 'You told the AI Bookkeeper' : 'You confirmed the AI\'s guess'); say(`Done: ${plural(n, 'transaction')} under ${esc(acc(g.cat).name)}.`); next(); };
  acts.bkPick = () => {
    const g = BK.cur, cat = curSel(); if (!cat) { toast('Choose a category first'); return; }
    if (g.type !== 'group') return;
    me(acc(cat).name); const n = applyGroup(g, cat, 'You chose this in the AI Bookkeeper'); say(`Done: ${plural(n, 'transaction')} under ${esc(acc(cat).name)}. I'll remember that.`); next();
  };
  acts.bkStShow = () => {
    const r = BK.cur.r;
    L.modal(`<h2>What I read from ${esc(BK.cur.f.name)}</h2><div class="table-wrap" style="max-height:460px;overflow:auto"><table><thead><tr><th>Date</th><th>Description</th><th class="num">Amount</th></tr></thead><tbody>
      ${r.txns.map(t => `<tr><td class="num small">${usDate(t.date)}</td><td>${esc(t.payee)}${t.memo ? '<div class="memo">' + esc(t.memo) + '</div>' : ''}</td><td class="num ${t.amount > 0 ? 'pos' : ''}">${money(t.amount)}</td></tr>`).join('')}</tbody></table></div>
      <p class="small muted">${r.kind === 'credit' ? 'Charges are negative, payments and credits positive.' : 'Money out is negative, deposits positive.'}</p><div class="actions"><button class="btn" id="bkSC">Close</button></div>`, c => { c.querySelector('#bkSC').onclick = L.closeModal; });
  };
  acts.bkStImport = async () => {
    const x = BK.cur, sel = document.querySelector('#bkStAcct'), id = sel ? sel.value : 'new';
    me('Bring them in' + (id !== 'new' && acc(id) ? ' to ' + acc(id).name : ''));
    busy('Bringing in the transactions…');
    try {
      const res = await importPdfStatement(x, id === 'new' ? '' : id);
      const t = res.target, bal = C.natural(t, C.debits(L.live())[t.id]);
      say(`<b>${esc(t.name)}</b>: ${plural(res.n, 'new transaction')}${x.r.txns.length - res.n ? ' (' + (x.r.txns.length - res.n) + ' were already there)' : ''}${res.auto ? ', ' + res.auto + ' sorted by your rules and past choices' : ''}${res.matched ? ', ' + plural(res.matched, 'transfer') + ' matched' : ''}. Balance now ${money(bal)}${t.type === 'liability' ? ' owed' : ''}.`);
      BK.cur = null;
      // the same PDF's check pictures: who each check was paid to
      if (x.r.txns.some(t => t.checkNum) && ready()) {
        busy('Reading the check pictures in ' + x.f.name + '…');
        const P = pdfProgress(); await H2().readPdf(x.f, P);
        const inBooks = (P.items || []).filter(c => c.tid && !c.done);
        if (inBooks.length) { const asked = askChecks(inBooks); say(`I found ${plural(inBooks.length, 'check picture')} in the same PDF.${asked ? ' I\'ll show you each one. Tell me what it was for.' : ' I kept them with your books.'}`); }
      }
    } catch (e) { say('Something went wrong: ' + esc(e.message), 'err'); }
    busy(''); BK.started = true;
    await sortWaiting(true); busy(''); next();
  };
  acts.bkCardFrom = b => {
    const x = BK.cur, TL = window.ledgerTxnList; if (!x || x.type !== 'cardpay') return;
    const g = CP.describe(S(), x.ids); if (!g) return next();
    const ids = TL ? TL.ticked(g.key, g.ids) : g.ids, rest = g.ids.filter(id => ids.indexOf(id) < 0);
    if (!ids.length) { toast('Tick at least one first'); return; }
    const r = CP.answer(S(), ids, b.dataset.to, { leftOut: rest }), n = r.n, m = r.matched;
    if (!r.to) return;
    if (TL) TL.clear(g.key);
    L.save(); L.updateBadge(); BK.stats.asked++; me(r.name);
    say(`Done: ${plural(n, 'payment')} recorded as money moved ${isCard(acc(x.acct)) ? 'from ' + esc(r.name) : 'to ' + esc(r.name)}${m ? ', and ' + plural(m, 'one') + ' matched with the other side' : ''}.${isCard(acc(x.acct)) ? ' Next time I\'ll do this on my own.' : ''}`);
    if (rest.length) BK.q.unshift(Object.assign({}, x, { ids: rest }));   // the unticked ones stay a question
    next();
  };
  acts.bkSkip = () => { me('Skip'); BK.stats.skipped++; next(); };
  // one line, what the owner said about it, and the choices -> the AI's answer. Also used by "Do my books" (dobooks.js). Changes nothing.
  function sayToAI(t, text, cats) {
    const h = H(), a = acc(t.accountId) || {};
    return SV.post('/api/ai/categorize', { business: S().company, notes: (h.notesFor ? h.notesFor() : S().aiNotes || '').slice(0, 2600) + '\n\nTHE OWNER JUST SAID ABOUT "' + t.payee + '": ' + text + '\nFollow what the owner said.', categories: cats.map(c => ({ name: c.name, type: c.type })), rules: h.rulesForAI(), examples: h.examples(),
      txns: [{ id: t.id, date: t.date, payee: t.payee, memo: (t.memo || '') + ' | owner says: ' + text, amount: t.amount, account: a.name, accountKind: a.detail === 'credit' ? 'credit card' : 'bank', bankDeposit: L.isBankDeposit(t) }] });
  }
  ST.sayToAI = sayToAI;
  acts.bkSay = async (b, said) => {
    const g = BK.cur, text = String(said || '').trim().slice(0, 300); if (!g || !text || BK.busy) return;
    const W = window.LedgerCheckWords, t = S().txns.find(y => y.id === g.ids[0]), all = H().categoryList().filter(a => L.allowedCat(t, a.id)).concat(window.LedgerDoBooksRules.missing(S().accounts, t.amount < 0 ? ['expense', 'equity', 'asset'] : ['equity']));
    // the words name a category ("payroll"): that one, without asking the AI. What was ruled out ("not taxes") is not offered to it.
    const cats = W.allowed(text, all), c0 = W.named(text, cats);
    if (!c0 && window.LedgerAI && !(await window.LedgerAI.ready())) { const el = document.querySelector('#askQ'); if (el) el.value = text; ST.draft = text; return; }
    me(text); busy('Thinking…');
    try {
      const x = c0 ? null : (await sayToAI(t, text, cats)).results[0], c = c0 || (x && cats.find(c => c.name === x.category));
      if (c) { g.cat = c.id || ''; g.newCat = c.id ? null : { name: c.name, type: c.type }; g.said = true; g.reason = ''; BK.curN = ST.stamp(); }
      else say('I couldn\'t match that to a category. Pick one from the list.', 'err');
    } catch (e) { say('The AI stopped: ' + esc(e.message), 'err'); }
    busy('');
  };
  acts.bkDoc = () => {
    const x = BK.cur, d = x.d, t = S().txns.find(y => y.id === (document.querySelector('#bkMatch') || {}).value); if (!t) return;
    const pay = (document.querySelector('#bkPayee') || {}).value.trim(), cat = curSel();
    if (pay) { if (!t.origPayee) t.origPayee = t.payee; t.payee = pay; }
    const label = x.kind[0].toUpperCase() + x.kind.slice(1), note = label + (d.number ? ' #' + d.number : '') + (d.memo ? ' ' + d.memo : '');
    if ((t.memo || '').indexOf(note) < 0) t.memo = ((t.memo ? t.memo + ' · ' : '') + note).trim();
    t.doc = { kind: d.kind, vendor: d.vendor, date: d.date, total: d.total, tax: d.tax, number: d.number };
    if (cat && L.allowedCat(t, cat)) { t.categoryId = cat; t.why = 'From the ' + x.kind + ' you gave the AI Bookkeeper'; }
    L.save(); L.updateBadge(); BK.stats.asked++;
    me('Yes' + (cat ? ', ' + acc(cat).name : '')); say(`Saved: ${esc(t.payee)} ${money(t.amount)}${cat ? ' under ' + esc(acc(cat).name) : ''}, with the ${x.kind} noted.`); next();
    if (cat && window.LedgerAutoBooks) window.LedgerAutoBooks.learn([t.id]);
  };
  acts.bkRoute = async b => {
    const x = BK.cur; x.r.company = b.dataset.co;
    me(b.textContent); pendingRoutes--;
    if (BK.q.some(y => y.type === 'route')) { next(); return; }
    BK.cur = null; BK.started = true;
    await afterRoutes();
  };
  acts.bkRouteSkip = async () => {
    const x = BK.cur; x.r.n = 0; me('Leave it out');
    if (BK.q.some(y => y.type === 'route')) { next(); return; }
    BK.cur = null; BK.started = true;
    await afterRoutes();
  };
  async function afterRoutes() {
    const goOn = await importNow().catch(e => { say('Something went wrong: ' + esc(e.message), 'err'); return false; });
    if (goOn) {
      const later = BK.later || { pdf: [], img: [] }; BK.later = null;
      try { for (const f of later.pdf) await pdfFile(f); for (const f of later.img) await picture(f, await H().shrink(f), f.name); } catch (e) { say('Something went wrong: ' + esc(e.message), 'err'); }
      busy(''); await sortWaiting(true);
    }
    busy(''); next();
  }
  acts.bkStart = async () => { if (BK.busy) return; BK.started = true; me('Sort what\'s waiting'); await sortWaiting(false); busy(''); next(); };
  acts.bkFiles = () => { const i = document.querySelector('#bkIn'); if (i) i.click(); };
  acts.bkMonth = () => { ST.tab = 'month'; L.render(); };
  acts.bkClear = () => { BK.msgs = []; BK.q = []; BK.cur = null; BK.started = false; L.render(); };
  acts.bkShowAuto = () => {
    const rows = BK.auto.map(a => S().txns.find(t => t.id === a.id)).filter(Boolean);
    L.modal(`<h2>What the AI sorted on its own</h2><p class="small muted" style="margin-top:0">It was sure about these. Change any of them on Transactions, and the AI learns from the fix.</p>
      <div class="table-wrap" style="max-height:420px;overflow:auto"><table><thead><tr><th>Date</th><th>Payee</th><th class="num">Amount</th><th>Category</th></tr></thead><tbody>
      ${rows.map(t => `<tr><td class="num small">${usDate(t.date)}</td><td>${esc(t.payee)}</td><td class="num">${money(t.amount)}</td><td>${esc((acc(t.categoryId) || {}).name || '')}</td></tr>`).join('')}</tbody></table></div>
      <div class="actions"><button class="btn" id="bkU">Undo all of these</button><button class="btn primary" id="bkC">Looks good</button></div>`, c => {
      c.querySelector('#bkC').onclick = L.closeModal; c.querySelector('#bkU').onclick = () => { L.closeModal(); acts.bkUndo(); };
    });
  };
  acts.bkUndo = () => {
    let n = 0; const ids = new Set();
    BK.auto.forEach(a => { const t = S().txns.find(y => y.id === a.id); if (t && t.aiCat && t.categoryId === t.aiCat) { t.categoryId = a.prev; delete t.aiCat; delete t.aiFixed; t.why = ''; ids.add(t.id); n++; } });
    if (S().aiLog) S().aiLog = S().aiLog.filter(e => !ids.has(e.id));
    BK.auto = []; L.save(); L.updateBadge(); say(`Undone: ${plural(n, 'transaction')} ${n === 1 ? 'is' : 'are'} back to uncategorized. Use "Sort what's waiting" when you want me to ask about them instead.`); draw();
  };

  // ---------------- what is typed in the one box ----------------
  // While a question that takes words is open, typed words answer it. A clear command ("move all ... to ...") or a question is still asked as before.
  // The same test as for the checks (checkchat-rules.js): a question, "undo", "go back", yes, no and skip are never what it was for.
  const looksAsked = q => { const W = window.LedgerCheckWords; return !!W.short(q) || W.isQuestion(q) || /^(how|what|when|why|which|who|where|show|run|open|list|tell me|is|are|did|do|does|can you|could you)\b/i.test(q); };
  ST.routeAnswer = q => {
    const x = BK.cur;
    if (!x || BK.busy || !['group', 'doc'].includes(x.type) || looksAsked(q) || (ST.isCommand && ST.isCommand(q))) return false;
    const el = document.querySelector('#askQ'); if (el) el.value = ''; ST.draft = '';
    if (x.type === 'group') { acts.bkSay(null, q); return true; }
    // a receipt: the words go in the name box; "Yes, save it" still has to be pressed
    const cat = curSel(); if (cat) x.cat = cat;
    x.typed = q.slice(0, 120);
    me(q); say(`I put <b>${esc(x.typed)}</b> in "Vendor". Check it, then press <b>Yes, save it</b>.`);
    BK.curN = ST.stamp(); draw();
    return true;
  };

  // ---------------- the screen: one chat for questions, commands and files ----------------
  const EXAMPLES = ['What were our biggest expenses last month?', 'How much do we owe on all credit cards?', 'Move all that say SPECTRUM to Utilities', 'Ignore everything that says PAYMENT THANK YOU'];
  let was = null;   // where the thread was scrolled to, before it is drawn again
  function thread() {
    const items = ST.chat.map(m => ({ n: m.n || 0, html: `<div class="msg ${m.role === 'user' ? 'q' : m.err ? 'a err' : 'a'}${m.html ? ' bk' : ''}">${m.html ? m.html : esc(m.text)}</div>` }))
      .concat(BK.msgs.map(m => ({ n: m.n || 0, html: `<div class="msg bk ${m.who === 'q' ? 'q' : m.who === 'err' ? 'a err' : 'a'}">${m.html}</div>` })));
    if (BK.cur && !BK.busy) items.push({ n: BK.curN || 0, html: `<div class="msg bk a bk-card" id="bkCard">${card(BK.cur)}${BK.q.length && BK.cur.type !== 'check' && BK.cur.type !== 'checkpics' ? `<div class="small muted" style="margin-top:6px">${plural(BK.q.length, 'more question')} after this.</div>` : ''}</div>` });
    return items.sort((a, b) => a.n - b.n).map(x => x.html).join('');
  }
  ST.tabViews = ST.tabViews || {};
  ST.tabViews.chat = o => {
    if (ST.bkAutoStart && !BK.busy) { ST.bkAutoStart = false; setTimeout(acts.bkStart, 50); }
    else if (BK.started && !BK.cardChecked && !BK.busy) { BK.cardChecked = true;   // Dec 22 2026: not on merely opening the chat (it is the front door now): only once the person has started bookkeeping work here
      setTimeout(() => { if (fixCardPayments()) { BK.started = true; if (!BK.cur) next(); } draw(); }, 50); }
    const oldBox = document.querySelector('#askQ'), oldThread = document.querySelector('#chat'), oldMore = document.querySelector('.ac-more');
    if (oldBox) ST.draft = oldBox.value;
    was = oldThread ? { top: oldThread.scrollTop, bottom: oldThread.scrollHeight - oldThread.scrollTop - oldThread.clientHeight < 40, key: oldThread.dataset.key, typing: document.activeElement === oldBox } : null;
    const moreOpen = !!(oldMore && oldMore.open);
    const waiting = ST.sortable ? ST.sortable().length : 0, checks = ST.checkButton ? ST.checkButton('ac-chip') : '', started = ST.chat.length || BK.msgs.length || BK.cur || BK.busy || ST.asking;
    const intro = `Hi! Drop your files here and I'll do the bookkeeping for <b>${esc(S().company)}</b>. I only ask about what I can't figure out.<br>I can read:<br>• bank and card statements (.QBO, .QFX, .OFX), for any of your companies<br>• PDF bank statements with check pictures, or photos of checks (you tell me what each check was for)<br>• receipts, bills and invoices (photos, screenshots or PDFs)`;
    const welcome = `<div class="msg bk a">${intro}</div><div class="msg bk a">You can also ask about this company's books, or tell me to delete, ignore, move, rename or set the store of transactions. I always show you the list first, and nothing changes until you click. Answers to my questions are saved right away. Anything I sort on my own can be undone, and I learn from your answers. For exact figures you'll file or send, check them in Reports.</div>
      <div class="examples">${EXAMPLES.map(q => `<button class="btn" data-act="aiEx">${esc(q)}</button>`).join('')}</div>`;
    const more = `<details class="ac-more"${moreOpen ? ' open' : ''}><summary class="link ac-link">More tools</summary><div class="ac-menu">
      ${ST.otherTabs().filter(([k]) => !(k === 'sort' && !waiting && checks)).map(([k, n]) => `<button class="btn" data-act="aiTab" data-tab="${k}">${n}${k === 'sort' && waiting ? ' (' + waiting + ')' : ''}</button>`).join('')}
      ${ST.lookupButton ? ST.lookupButton('btn') : ''}${ST.checkButton ? ST.checkButton('btn') : ''}${ST.toolButtons()}${ST.chat.length || BK.msgs.length ? '<button class="btn" data-act="aiClearAll">Clear chat</button>' : ''}</div></details>`;
    const key = [ST.seq || 0, ST.asking ? 1 : 0, BK.busy, BK.cur ? BK.curN : ''].join('|');
    const income = ST.incomeChip ? ST.incomeChip() : '';
    return `<div class="ac" id="bkDrop">${ST.headRow(more)}<p class="ac-status">${o.statusLine}</p>
      <div class="chat" id="chat" data-key="${esc(key)}" role="log" aria-label="Chat with the AI bookkeeper">${started ? '' : welcome}${thread()}
      ${ST.asking ? '<div class="msg a"><span class="spin"></span>Thinking…</div>' : ''}${BK.busy ? `<div class="msg bk a"><span class="spin"></span>${esc(BK.busy)}</div>` : ''}</div>
      <div class="ac-foot">${(waiting || checks || income) && !BK.cur && !BK.busy ? `<div class="ac-chips">${waiting ? `<button class="ac-chip" data-act="bkStart">Sort the ${plural(waiting, 'transaction')} waiting</button>` : ''}${checks}${ST.lookupButton ? ST.lookupButton('ac-chip') : ''}${income}</div>` : ''}
      <div class="ac-box"><button type="button" class="ac-plus" data-act="bkFiles" aria-label="Add files" title="Add statements, PDFs or receipt photos"${BK.busy ? ' disabled' : ''}>+</button><input type="file" id="bkIn" multiple hidden accept=".qbo,.qfx,.ofx,.QBO,.QFX,.OFX,.pdf,image/*,.heic,.csv,.xlsx,.xls,.iif"><textarea id="askQ" rows="1" placeholder="Ask, or tell me what to do…" maxlength="1000" aria-label="Your question or instruction">${esc(ST.draft || '')}</textarea><button type="button" class="ac-send" data-act="aiAsk" aria-label="Send"${ST.asking ? ' disabled' : ''}>↑</button></div>
      <p class="ac-note">The AI can be wrong. Check the numbers in Reports.</p></div></div>`;
  };
  acts.aiClearAll = () => { ST.chat = []; acts.bkClear(); };
  const prevAfter = afterRender.ai;
  afterRender.ai = () => {
    if (prevAfter) prevAfter();
    if (!ST.isChat()) return;
    const inp = document.querySelector('#bkIn'); if (inp) inp.addEventListener('change', () => { const f = Array.from(inp.files); inp.value = ''; handleFiles(f); });
    const dz = document.querySelector('#bkDrop');
    if (dz) {
      dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('bk-over'); });
      dz.addEventListener('dragleave', e => { if (!dz.contains(e.relatedTarget)) dz.classList.remove('bk-over'); });
      // stopPropagation: the page-wide drop (app.js) would otherwise also open the Import page over the chat
      dz.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); dz.classList.remove('bk-over'); handleFiles(e.dataTransfer.files); });
    }
    const box = document.querySelector('#askQ');
    if (box) {
      const grow = () => { box.style.height = 'auto'; if (box.value) box.style.height = Math.min(box.scrollHeight, 140) + 'px'; };
      box.addEventListener('input', () => { ST.draft = box.value; grow(); }); grow();
      if (was && was.typing) box.focus({ preventScroll: true });
    }
    // newest message in view; someone who scrolled up to read is left where they are
    const t = document.querySelector('#chat');
    if (t) {
      if (was && was.key === t.dataset.key && !was.bottom) t.scrollTop = was.top;
      else if (ST.chat.length || BK.msgs.length || BK.cur || BK.busy || ST.asking) {
        t.scrollTop = t.scrollHeight;
        const c = document.querySelector('#bkCard');   // a tall question that is the newest thing: show its top
        if (c && c === t.lastElementChild && c.offsetHeight > t.clientHeight) t.scrollTop += c.getBoundingClientRect().top - t.getBoundingClientRect().top;
      }
    }
  };
  // The More tools list closes when something else is tapped
  document.addEventListener('click', e => { const m = document.querySelector('.ac-more[open]'); if (m && (!m.contains(e.target) || e.target.closest('.ac-menu button'))) m.open = false; });
  // With the on-screen keyboard open, fit the page into what is left, so the typing box stays above it
  const vv = window.visualViewport;
  if (vv) vv.addEventListener('resize', () => {
    const typing = document.activeElement && document.activeElement.id === 'askQ', open = typing && innerHeight - vv.height > 150;
    const root = document.documentElement;
    root.classList.toggle('ac-kb', open);
    if (open) { root.style.setProperty('--ac-vvh', vv.height + 'px'); scrollTo(0, 0); const t = document.querySelector('#chat'); if (t) t.scrollTop = t.scrollHeight; }
  });

  // Import .QBO page: after importing, go straight to the Bookkeeper
  const baseImport = acts.doImport;
  if (baseImport) acts.doImport = b => {
    baseImport(b);
    if (!window.LedgerDoBooks && !L.viewState.import.pending && ready() && !(window.LedgerAI && window.LedgerAI.isOff()) && H().candidates && H().candidates().length) { ST.tab = 'chat'; ST.bkAutoStart = true; L.go('ai'); }
  };
  // Bank and card registers: upload statements straight into that account; then the Bookkeeper sorts them
  const baseReg = L.views.register;
  L.views.register = () => {
    const html = baseReg(), a = acc(L.viewState.register.acct);
    if (!a || !(isBank(a) || isCard(a))) return html;
    return html.replace('<button class="btn" data-act="exportRegister">', `<label class="btn primary" for="regUp" title="Add statement files (.QBO, .QFX, .OFX) to ${esc(a.name)}">Upload statements</label><input type="file" id="regUp" multiple hidden accept=".qbo,.qfx,.ofx,.QBO,.QFX,.OFX,.pdf,.PDF"><button class="btn" data-act="exportRegister">`);
  };
  document.addEventListener('change', async e => {
    if (e.target.id !== 'regUp' || !e.target.files.length) return;
    let files = Array.from(e.target.files); e.target.value = '';
    const a = acc(L.viewState.register.acct); if (!a) return;
    const pdfs = files.filter(f => /\.pdf$/i.test(f.name)); files = files.filter(f => !/\.pdf$/i.test(f.name));
    if (pdfs.length && !files.length) { BK.forceAcct = a.id; ST.tab = 'chat'; L.go('ai'); await handleFiles(pdfs); BK.forceAcct = null; return; }
    let added = 0, dup = 0, skipped = [];
    for (const f of files) {
      let stmts; try { stmts = C.parseOFX(await f.text()); } catch (err) { skipped.push(f.name + ' (not a statement file)'); continue; }
      for (const st of stmts) {
        const other = st.acctId && S().accounts.find(x => x.id !== a.id && x.ofxId && String(x.ofxId) === String(st.acctId));
        if (other) { skipped.push(f.name + ' is for ' + other.name); continue; }
        if ((st.kind === 'credit') !== isCard(a)) { skipped.push(f.name + ' is a ' + (st.kind === 'credit' ? 'credit card' : 'bank') + ' statement'); continue; }
        st.fileName = f.name; st.target = a.id;
        const before = st.txns.length, r = L.doImport(st); added += r.n; dup += before - r.n;
      }
    }
    if (L.smartCategorizeExisting) L.smartCategorizeExisting();
    L.save(); L.updateBadge();
    toast(`${plural(added, 'new transaction')} added to ${a.name}${dup ? ' · ' + dup + ' already there' : ''}${skipped.length ? ' · skipped: ' + skipped.join('; ') : ''}`);
    if (pdfs.length) { BK.forceAcct = a.id; ST.tab = 'chat'; L.go('ai'); await handleFiles(pdfs); BK.forceAcct = null; return; }
    if (!window.LedgerDoBooks && added && ready() && !(window.LedgerAI && window.LedgerAI.isOff()) && H().candidates && H().candidates().length) { ST.tab = 'chat'; ST.bkAutoStart = true; L.go('ai'); } else L.render();
  });
  // after Import › PDF statement: read the check pictures in the same PDF (needs the AI) and ask who each was paid to
  window.LedgerAfterPdfImport = async f => {
    if (!ready() || BK.busy) return false;
    if (window.LedgerAI && !(await window.LedgerAI.ready(true))) { toast('AI is turned off for this company, so the check pictures were not read. The checks are in as "CHECK 1234".'); return true; }
    ST.tab = 'chat'; L.go('ai'); BK.started = true;
    busy('Reading the check pictures in ' + f.name + '…');
    try {
      const P = pdfProgress(); await H2().readPdf(f, P);
      const inBooks = (P.items || []).filter(c => c.tid && !c.done);
      if (inBooks.length) { const asked = askChecks(inBooks); say(`<b>${esc(f.name)}</b> is imported. I found ${plural(inBooks.length, 'check picture')} in it.${asked ? ' I\'ll show you each one. Tell me what it was for.' : ' I kept them with your books.'}`); }
      else say(`<b>${esc(f.name)}</b> is imported. I didn't find check pictures I could match to its checks.`);
    } catch (e) { say('I couldn\'t read the check pictures: ' + esc(e.message), 'err'); }
    busy(''); next(); return true;
  };
  ST.bkFiles = handleFiles; // for tests
})();
