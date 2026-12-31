/* Ledger Desk: scan a bill or receipt into an expense.
   The photo is made smaller here in the browser and read by the owner's AI PC (the same /api/ai/document job the AI Assistant's
   Receipts tab uses). What it reads fills a card that the person checks. NOTHING goes into the books until they tap Save.
   The photo is kept with the entry, locked in the browser with its own key; that key lives inside the locked books. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer;
  if (!L || !SV) return;
  const { C, views, acts, viewState, render, save, toast, modal, closeModal, esc, money, usDate, uid, today, acc } = L;
  const main = document.getElementById('main');
  const MAX_PAGES = 6, LONG_SIDE = 1600;
  const BILL = '__bill', CASH = '__cash';

  const fresh = () => ({ snapId: '', dupTitle: '', ask: '', step: 'start', pages: [], form: null, flags: {}, how: '', ai: '', note: '', progress: '', dup: null, saved: null, saving: false, error: '', token: 0, adding: false });
  const ST = viewState.scan = fresh();
  const reset = () => { const token = ST.token + 1; Object.assign(ST, fresh(), { token }); };
  const show = () => { if (L.view === 'scan') render(); };
  const top = () => { show(); main.scrollTop = 0; };
  const canEdit = () => SV.current().role !== 'view';
  window.ledgerScanUnsaved = () => ST.pages.length > 0 && ST.step !== 'saved';
  window.ledgerScanGo = () => { if (ST.step === 'saved') reset(); };

  // ---------------- pictures ----------------
  function jpeg(source, width, height) {
    let side = LONG_SIDE, quality = 0.82, url = '';
    for (let tries = 0; tries < 4; tries++) {
      const k = Math.min(1, side / Math.max(width, height));
      const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(width * k)); cv.height = Math.max(1, Math.round(height * k));
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(source, 0, 0, cv.width, cv.height);
      url = cv.toDataURL('image/jpeg', quality);
      if (url.length < 900000) break;
      side = Math.round(side * 0.85); quality -= 0.07;
    }
    return url;
  }
  let PJ = null;
  async function pdfPages(file, room) {
    if (!PJ) { PJ = await import(new URL('vendor/pdf.min.js', document.baseURI).href); PJ.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', document.baseURI).href; }
    const doc = window.LedgerPdfStatement && window.LedgerPdfStatement.openPdf ? (await window.LedgerPdfStatement.openPdf(file, PJ)).doc
      : await PJ.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    const out = [];
    for (let n = 1; n <= Math.min(doc.numPages, room); n++) {
      const page = await doc.getPage(n), v0 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(3, LONG_SIDE / Math.max(v0.width, v0.height)) });
      const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      out.push(jpeg(cv, cv.width, cv.height));
    }
    if (doc.numPages > room) toast('Only the first ' + room + ' page' + (room === 1 ? '' : 's') + ' of that PDF were added.');
    return out;
  }
  async function addFiles(files) {
    const token = ST.token;
    ST.adding = true; show();
    for (const file of Array.from(files)) {
      const room = MAX_PAGES - ST.pages.length;
      if (room <= 0) { toast('That is the most pages for one bill (' + MAX_PAGES + ').'); break; }
      try {
        let got;
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) got = await pdfPages(file, room);
        else { const bmp = await createImageBitmap(file); got = [jpeg(bmp, bmp.width, bmp.height)]; bmp.close(); }
        if (token !== ST.token) return;
        ST.pages.push(...got);
      } catch (e) { if (token !== ST.token) return; toast('Could not open ' + (file.name || 'that file') + '. Take a photo, or choose a JPG, PNG or PDF.'); }
    }
    ST.adding = false;
    if (ST.pages.length && ST.step === 'start') ST.step = 'pages';
    show();
  }
  // Two file boxes live outside the screen, so redrawing it never loses a picture that is on its way
  function picker(id, attributes) {
    const input = document.createElement('input');
    input.type = 'file'; input.id = id; input.hidden = true;
    for (const [k, v] of Object.entries(attributes)) input.setAttribute(k, v);
    input.addEventListener('change', () => { const files = Array.from(input.files || []); input.value = ''; if (!files.length) return; window.ledgerScanGo(); if (L.view !== 'scan') L.go('scan'); void addFiles(files); });
    document.body.appendChild(input);
    return input;
  }
  const camera = picker('scanCamera', { accept: 'image/*', capture: 'environment' });
  const chooser = picker('scanFile', { accept: 'image/*,application/pdf,.pdf', multiple: '' });

  // ---------------- which category, and why ----------------
  const expenses = () => L.S.accounts.filter(a => a.type === 'expense' && !a.archived && !a.sys);
  const expense = id => { const a = acc(id); return !!a && a.type === 'expense' && !a.archived && !a.sys; };
  const STOP = new Set(['the', 'and', 'inc', 'llc', 'co', 'corp', 'company', 'ltd', 'store', 'of']);
  const words = s => String(s || '').toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9&]+/).filter(w => w.length > 1 && !/^\d+$/.test(w) && !STOP.has(w));
  // The first two real words must agree ("City Gas" is not "City Water"); a one-word name such as "Walmart" matches on that word
  function sameName(a, b) {
    const x = words(a), y = words(b), n = Math.min(2, x.length, y.length);
    return n > 0 && x.slice(0, n).join(' ') === y.slice(0, n).join(' ');
  }
  const bills = () => ((L.S.business || {}).documents || []).filter(d => d.kind === 'bill' && d.state !== 'void');
  const billCents = d => d.lines.reduce((n, l) => n + l.total, 0) - (d.discount || 0);
  // The owner's Bank Rules first, then what this supplier was before, and only then the AI's guess
  function suggest(vendor, total, aiName) {
    const rule = C.matchRule(L.S.rules, { payee: vendor, memo: '', amount: -(total || 0.01) });
    if (rule && expense(rule.categoryId)) return { id: rule.categoryId, how: 'rule', text: 'From your Bank Rule “' + rule.match + '”', rule };
    const key = C.normPayee(vendor), before = key && L.memorized()[key];
    if (before && expense(before)) return { id: before, how: 'history', text: 'Same as before for this supplier' };
    const bill = bills().filter(d => expense(d.categoryId) && sameName(d.contact.name, vendor)).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (bill) return { id: bill.categoryId, how: 'history', text: 'Same as this supplier’s last bill' };
    const guess = aiName && expenses().find(a => a.name.toLowerCase() === String(aiName).toLowerCase());
    if (guess) return { id: guess.id, how: 'ai', text: 'The AI’s guess' };
    return { id: '', how: '', text: '' };
  }
  function useSuggestion() {
    const f = ST.form, s = suggest(f.vendor, Number(f.total) || 0, ST.ai);
    f.category = s.id; ST.how = s.text;
    if (s.how === 'ai') ST.flags.category = 'Check this: it is only the AI’s guess.';
    else if (!s.id) ST.flags.category = 'Pick a category.';
    else delete ST.flags.category;
    if (s.rule && s.rule.store) f.store = s.rule.store;
  }

  // ---------------- paid from ----------------
  const paidFromAccounts = () => L.sortAccs(L.registers().filter(a => a.type === 'asset' || a.detail === 'credit'));
  const fromKey = () => 'ld-scan-from:' + SV.current().file;
  function lastFrom() {
    let id = ''; try { id = localStorage.getItem(fromKey()) || ''; } catch (e) { /* none */ }
    return paidFromAccounts().some(a => a.id === id) ? id : '';
  }

  const RC = () => window.LedgerReceipts;
  // ---------------- reading with the AI PC ----------------
  const cents = v => Math.round((Number(v) || 0) * 100);
  function merge(pages) {
    const first = k => (pages.find(p => p[k]) || {})[k] || '';
    const lastNumber = k => { const hit = pages.filter(p => Number(p[k]) > 0).pop(); return hit ? Number(hit[k]) : 0; };
    return {
      kind: first('kind') || 'receipt', vendor: first('vendor'), number: first('number'), date: first('date'), dueDate: first('dueDate'), memo: first('memo'), category: first('category'),
      total: lastNumber('total'), tax: lastNumber('tax'), items: pages.flatMap(p => p.items || []).slice(0, 30),
      totals: [...new Set(pages.filter(p => Number(p.total) > 0).map(p => cents(p.total)))]
    };
  }
  function formOf(d) {   // what was read, as the form has it (receipts.js uses it without the screen)
    const flags = {};
    const now = today(), old = new Date(); old.setFullYear(old.getFullYear() - 1);
    const items = d.items || [], sum = items.reduce((n, i) => n + cents(i.amount), 0), total = cents(d.total);
    const form = {
      vendor: d.vendor || '', number: d.number || '', date: d.date || now, due: d.dueDate || '', total: d.total ? Number(d.total).toFixed(2) : '', tax: d.tax ? Number(d.tax).toFixed(2) : '',
      note: d.memo || items.map(i => i.description).filter(Boolean).slice(0, 3).join(', '), category: '', from: d.kind === 'receipt' ? lastFrom() : '', store: '', items
    };
    if (!d.vendor) flags.vendor = 'Check this: the supplier name could not be read.';
    if (!d.date) flags.date = 'Check this: the date could not be read, so today is filled in.';
    else if (d.date > now) flags.date = 'Check this: the date is in the future.';
    else if (d.date < old.toISOString().slice(0, 10)) flags.date = 'Check this: the date is more than a year old.';
    if (!total) flags.total = 'Check this: the total could not be read.';
    else if ((d.totals || []).length > 1) flags.total = 'Check this: the pages show different totals.';
    else if (items.length && items.length < 8 && Math.abs(sum - total) > 2 && Math.abs(sum + cents(d.tax) - total) > 2) flags.total = 'Check this: the lines on it do not add up to the total.';
    if (total && cents(d.tax) >= total) flags.tax = 'Check this: the tax is as large as the total.';
    return { form, flags, ai: d.category || '' };
  }
  function fillForm(d) {
    const r = formOf(d);
    ST.form = r.form; ST.flags = r.flags; ST.ai = r.ai;
    useSuggestion();
  }
  function typeIt(note) {
    ST.token++;
    fillForm({ kind: 'receipt', items: [] });
    ST.flags = {}; ST.how = '';
    ST.note = note; ST.step = 'review';
    top();
  }
  async function read() {
    if (!ST.pages.length || ST.step === 'reading') return;
    if (window.LedgerAI && !(await window.LedgerAI.ready())) { typeIt('AI is turned off for this company, so the photo was not sent to be read. Type it in below; the photo is kept with it. You can turn AI on in Company & Backup.'); return; }
    if (ST.step === 'reading') return;
    const token = ++ST.token;
    ST.step = 'reading'; ST.progress = 'Asking the AI computer…'; ST.note = ''; top();
    const gone = () => token !== ST.token;
    try {
      const status = await SV.api('/api/ai/status');
      if (gone()) return;
      if (!status.ok) { typeIt('The AI computer is not connected, so nothing was read. Type it in below; the photo is kept with it.'); return; }
      if (status.hasVision === false) { typeIt('The AI computer is not ready to read pictures yet. Type it in below; the photo is kept with it.'); return; }
      const categories = expenses().map(a => a.name), answers = [];
      for (let i = 0; i < ST.pages.length; i++) {
        ST.progress = status.busy ? 'The AI computer is busy with another job. This one is waiting its turn…' : 'Reading' + (ST.pages.length > 1 ? ' page ' + (i + 1) + ' of ' + ST.pages.length : ' it') + '…';
        show();
        answers.push(await SV.post('/api/ai/document', { image: ST.pages[i], categories }));
        if (gone()) return;
      }
      const d = merge(answers);
      fillForm(d);
      if (RC()) { ST.progress = 'Looking for the charge in your books…'; show(); }
      if (RC() && await RC().now(d, gone)) return;   // receipts.js: sure of everything, so it is filed already
      if (gone()) return;
      ST.step = 'review'; top();
    } catch (e) {
      if (gone() || e.message === 'signed out') return;
      typeIt('The AI could not read it (' + e.message + ') Type it in below, or try again.');
    }
  }

  // ---------------- already in the books? ----------------
  const dayGap = (from, to) => Math.round((new Date(to) - new Date(from)) / 864e5);
  function duplicates(f) {
    const total = cents(f.total), number = String(f.number || '').trim().toLowerCase(), found = [];
    const sameNumber = n => !!number && String(n || '').trim().toLowerCase() === number;
    for (const d of bills()) {
      if (!sameName(d.contact.name, f.vendor)) continue;
      if (sameNumber(d.reference) || (d.date === f.date && billCents(d) === total)) found.push({ bill: d.id, title: d.number + ' · ' + d.contact.name, date: d.date, amount: billCents(d) / 100, why: sameNumber(d.reference) ? 'Same supplier and number' : 'Same supplier, date and total' });
    }
    for (const t of L.live()) {
      const account = acc(t.accountId);
      if (t.amount >= 0 || !account || (account.type !== 'asset' && account.type !== 'liability')) continue;
      const named = sameName(t.payee, f.vendor) || (t.doc && sameName(t.doc.vendor, f.vendor)), amount = cents(-t.amount) === total, gap = dayGap(f.date, t.date);
      let why = '';
      if (named && sameNumber(t.doc && t.doc.number)) why = 'Same supplier and number';
      else if (named && amount && t.date === f.date) why = 'Same supplier, date and total';
      else if (amount && !t.att && f.from !== BILL && (named ? gap >= -3 && gap <= 10 : gap >= 0 && gap <= 3) && /^(qbo|pdf|csv)$/.test(t.source || 'qbo')) why = 'This looks like the same charge from your bank';
      if (why) found.push({ txn: t.id, title: t.payee + ' · ' + account.name, date: t.date, amount: -t.amount, why, bank: /^(qbo|pdf|csv)$/.test(t.source || 'qbo') && !t.att });
    }
    return found.slice(0, 4);
  }

  // ---------------- keeping the photo ----------------
  const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
  async function storePhotos(pages) {
    const file = SV.current().file, out = [];
    save(); await SV.flushed();   // the company has to be on the server before a photo can be filed under it
    for (const page of pages) {
      const raw = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, unb64(page.slice(page.indexOf(',') + 1)));
      const r = await SV.post('/api/attach?file=' + encodeURIComponent(file), { iv: b64(iv), ct: b64(ct) });
      out.push({ id: r.id, key: b64(raw), type: 'image/jpeg' });
    }
    return out;
  }
  async function openPhotos(list) {
    const file = SV.current().file, out = [];
    for (const a of list) {
      const box = await SV.api('/api/attach?file=' + encodeURIComponent(file) + '&id=' + encodeURIComponent(a.id));
      const key = await crypto.subtle.importKey('raw', unb64(a.key), 'AES-GCM', false, ['decrypt']);
      out.push('data:image/jpeg;base64,' + b64(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct))));
    }
    return out;
  }
  async function viewPhotos(list) {
    if (!list || !list.length) return;
    modal('<h2>Photo</h2><p><span class="spin"></span>Opening…</p><div class="actions"><button class="btn" id="phClose">Close</button></div>', card => { card.querySelector('#phClose').onclick = closeModal; });
    try {
      const pages = await openPhotos(list);
      modal('<h2>Photo</h2>' + pages.map((p, i) => `<img class="scan-full" src="${p}" alt="Page ${i + 1}">`).join('') + '<div class="actions"><button class="btn" id="phClose">Close</button></div>', card => { card.querySelector('#phClose').onclick = closeModal; });
    } catch (e) { toast('Could not open the photo: ' + e.message); closeModal(); }
  }
  window.ledgerPhotos = { view: viewPhotos, store: storePhotos, open: openPhotos };

  // ---------------- saving ----------------
  function cashAccount() {
    let a = L.S.accounts.find(x => x.type === 'asset' && !x.archived && x.name.toLowerCase() === 'cash');
    if (!a) { a = { id: uid(), name: 'Cash', type: 'asset', detail: 'bank', sys: '' }; L.S.accounts.push(a); }
    return a.id;
  }
  const scanDoc = f => ({ kind: 'receipt', vendor: f.vendor.trim(), date: f.date, total: Number(f.total), tax: Number(f.tax) || 0, number: f.number.trim(), items: (f.items || []).filter(i => i && i.description).slice(0, 30).map(i => ({ d: String(i.description).slice(0, 60), a: Number(i.amount) || 0 })) });
  function addExpense(f) {
    const from = f.from === CASH ? cashAccount() : f.from;
    const memo = [f.number.trim() && '#' + f.number.trim(), f.note.trim(), Number(f.tax) > 0 && 'tax ' + money(Number(f.tax))].filter(Boolean).join(' · ');
    const t = { id: uid(), seq: Date.now(), source: 'scan', date: f.date, payee: f.vendor.trim(), memo, amount: -cents(f.total) / 100, accountId: from, categoryId: f.category, doc: scanDoc(f), why: 'Scanned receipt' };
    if (f.store) t.store = f.store;
    L.S.txns.push(t);
    try { localStorage.setItem(fromKey(), from); } catch (e) { /* asked again next time */ }
    return { txn: t.id, what: 'expense' };
  }
  function addBill(f) {
    const state = L.S.business ||= { contacts: [], items: [], documents: [] };
    const name = f.vendor.trim();
    let contact = state.contacts.find(c => c.name.toLowerCase() === name.toLowerCase());
    if (!contact) { contact = { id: uid(), name, kind: 'supplier', email: '', phone: '', address: '', archived: false }; state.contacts.push(contact); state.contacts.sort((a, b) => a.name.localeCompare(b.name)); }
    else if (contact.kind === 'customer') contact.kind = 'both';
    const nr = state.documents.filter(d => d.kind === 'bill').reduce((n, d) => Math.max(n, d.nr), 0) + 1;
    const doc = {
      id: uid(), kind: 'bill', nr, number: 'BILL-' + String(nr).padStart(4, '0'), state: 'issued', date: f.date, due: f.due && f.due >= f.date ? f.due : '',
      contact: { id: contact.id, name: contact.name, email: contact.email, phone: contact.phone, address: contact.address },
      lines: [{ name: (f.note.trim() || 'Scanned bill').slice(0, 150), quantity: 1000, rate: cents(f.total), total: cents(f.total), itemId: '' }],
      discount: 0, discountRate: 0, notes: Number(f.tax) > 0 ? 'Includes tax ' + money(Number(f.tax)) : '', reference: f.number.trim().slice(0, 80), quoteId: '', categoryId: f.category
    };
    state.documents.push(doc);
    return { bill: doc.id, what: 'bill' };
  }
  const record = ref => ref.txn ? L.S.txns.find(t => t.id === ref.txn) : ((L.S.business || {}).documents || []).find(d => d.id === ref.bill);
  async function keepPhoto(ref) {
    if (ST.snapId) { const t = record(ref); if (t) t.snap = ST.snapId; }   // from "Snap receipt": it leaves the waiting list once the books are saved
    ST.saved.photo = 'saving'; show();
    const token = ST.token, pages = ST.pages.slice();
    try {
      const att = await storePhotos(pages);
      const row = record(ref);   // looked up again: the books may have been re-read while the photo was going up
      if (!row) { if (window.ledgerPhotos.deleted) { window.ledgerPhotos.deleted([{ att }]); save(); } throw new Error('The entry is no longer in the books.'); }
      row.att = (row.att || []).concat(att);
      save();
      if (ST.snapId && RC()) RC().filed(ST.snapId, ref);
      if (token === ST.token) ST.saved.photo = 'ok';
    } catch (e) { if (token === ST.token) { ST.saved.photo = 'failed'; ST.saved.photoError = e.message; } }
    show();
  }
  function problem(f) {
    if (!f.vendor.trim()) return 'Type who it was from.';
    if (!f.date) return 'Pick the date.';
    if (!(Number(f.total) > 0)) return 'Type the total.';
    if (!expense(f.category)) return 'Pick a category.';
    if (!f.from) return 'Choose what it was paid from, or “Not paid yet”.';
    if (f.from !== BILL && f.from !== CASH && !paidFromAccounts().some(a => a.id === f.from)) return 'Choose what it was paid from.';
    if (f.from !== BILL && f.date > today()) return 'The date is in the future.';
    return '';
  }
  function saveEntry(anyway) {
    const f = ST.form;
    if (ST.saving || ST.step !== 'review' || !canEdit()) return;
    ST.error = problem(f);
    if (ST.error) { show(); return; }
    if (!anyway) {
      const dup = duplicates(f);
      if (dup.length) { ST.dup = dup; ST.dupTitle = ''; ST.ask = ''; show(); document.getElementById('scanDup')?.scrollIntoView({ block: 'center' }); return; }
    }
    ST.saving = true;
    const ref = f.from === BILL ? addBill(f) : addExpense(f);
    save();
    finish(ref, { what: ref.what, vendor: f.vendor.trim(), total: Number(f.total), category: (acc(f.category) || {}).name });
  }
  function finish(ref, info) {
    ST.saved = Object.assign({ ref, photo: '' }, info);
    ST.step = 'saved'; ST.saving = false; ST.dup = null; top();
    void keepPhoto(ref);
  }
  // The charge is already in the books (from the bank): put the photo on it instead of entering it twice
  function attachTo(id) {
    const t = L.S.txns.find(x => x.id === id), f = ST.form;
    if (!t || !canEdit() || ST.step !== 'review') return;
    const had = (t.att || []).length;
    t.doc = scanDoc(f);
    if (L.isUncat(t) && expense(f.category) && L.allowedCat(t, f.category)) { t.categoryId = f.category; t.why = 'From the scanned receipt'; }
    save();
    finish({ txn: id }, { had, what: 'attached', vendor: t.payee, total: -t.amount, category: (acc(t.categoryId) || {}).name });
  }

  // ---------------- the screen ----------------
  const flag = k => ST.flags[k] ? `<span class="scan-flag" id="flag-${k}">${esc(ST.flags[k])}</span>` : '';
  const cls = k => 'field' + (ST.flags[k] ? ' flagged' : '');
  const thumbs = removable => `<div class="scan-pages">${ST.pages.map((p, i) => `<figure><button type="button" class="scan-thumb" data-act="scanZoom" data-i="${i}" aria-label="Look at page ${i + 1}"><img src="${p}" alt="Page ${i + 1}"></button>${removable ? `<button type="button" class="btn scan-x" data-act="scanRemove" data-i="${i}" aria-label="Remove page ${i + 1}">Remove</button>` : ''}</figure>`).join('')}</div>`;
  function head(title, sub) { return `<div class="page-head"><div><h1>${title}</h1><p class="sub">${esc(sub)}</p></div></div>`; }

  views.scan = () => {
    if (!canEdit()) return head('Scan a bill or receipt', L.S.company) + '<div class="panel scan-box"><p>This company was shared with you to look at only, so nothing can be added.</p></div>';
    if (ST.step === 'start') return head('Scan a bill or receipt', 'Into ' + L.S.company) + `<div class="panel scan-box">
      <p class="muted">Take a clear photo of the whole page. An AI computer run by the person who runs this website reads it. When it is sure, it finds the bank charge, picks the category and attaches the picture by itself. Otherwise it asks you.</p>
      <div class="scan-buttons"><button type="button" class="btn primary scan-big scan-cta" data-act="scanCamera">Take a photo</button>
      <button type="button" class="btn scan-big" data-act="scanChoose">Choose a photo or PDF</button></div>
      ${ST.adding ? '<p><span class="spin"></span>Opening…</p>' : ''}</div>` + (RC() ? RC().panel() : '');
    if (ST.step === 'pages') return head('Scan a bill or receipt', 'Into ' + L.S.company) + `<div class="panel scan-box">${thumbs(true)}
      ${ST.adding ? '<p><span class="spin"></span>Opening…</p>' : ''}
      <div class="scan-buttons"><button type="button" class="btn primary scan-big" data-act="scanRead"${ST.adding || !ST.pages.length ? ' disabled' : ''}>Read it</button>
      <button type="button" class="btn scan-big" data-act="scanCamera">Add another page</button>
      <button type="button" class="btn scan-big" data-act="scanChoose">Choose a photo or PDF</button>
      <button type="button" class="link scan-link" data-act="scanRestart">Start over</button></div></div>`;
    if (ST.step === 'reading') return head('Reading…', 'Into ' + L.S.company) + `<div class="panel scan-box">${thumbs(false)}
      <p role="status"><span class="spin"></span>${esc(ST.progress)}</p>
      <div class="scan-buttons"><button type="button" class="btn scan-big" data-act="scanType">Don’t wait, I’ll type it</button></div></div>`;
    if (ST.step === 'saved') return savedCard();
    return reviewCard();
  };
  function reviewCard() {
    const f = ST.form, cash = L.S.accounts.some(a => a.type === 'asset' && !a.archived && a.name.toLowerCase() === 'cash');
    const cats = L.catOptions(f.category, '', false, true);
    const dupBox = ST.dup ? `<div class="scan-dup" id="scanDup" role="alert"><b>${esc(ST.dupTitle || 'This may already be in your books.')}</b>
        ${ST.dup.map(d => `<div class="scan-dup-row"><div>${esc(d.title)}<div class="small muted">${usDate(d.date)} · ${money(d.amount)} · ${esc(d.why)}</div></div>${d.bank ? `<button type="button" class="btn primary" data-act="scanAttach" data-id="${d.txn}">Add the photo to this one</button>` : ''}</div>`).join('')}
        <div class="scan-buttons"><button type="button" class="btn scan-big" data-act="scanAnyway">Save anyway</button><button type="button" class="btn scan-big" data-act="scanNotDup">Go back</button></div></div>` : '';   // a question about which charge it is comes first; a warning after Save sits next to the button
    return head('Check and save', 'Into ' + L.S.company) + `<div class="panel scan-box scan-review">
      ${thumbs(false)}
      ${ST.ask ? dupBox : ''}
      ${ST.ask && !ST.dup ? `<div class="scan-note" role="status"><b>${esc(ST.ask)}</b></div>` : ''}
      ${ST.note ? `<div class="scan-note" role="alert">${esc(ST.note)}<div><button type="button" class="btn" data-act="scanRead">Try the AI again</button></div></div>` : Object.keys(ST.flags).length ? '<p class="small muted">Compare these with the photo, especially the ones marked “Check this”.</p>' : '<p class="small muted">Compare these with the photo before you save.</p>'}
      <label class="${cls('vendor')}">Supplier<input type="text" data-scan="vendor" value="${esc(f.vendor)}" maxlength="100" autocomplete="off">${flag('vendor')}</label>
      <div class="scan-two">
        <label class="${cls('total')}">Total<input type="number" step="0.01" min="0" inputmode="decimal" data-scan="total" value="${esc(f.total)}" placeholder="0.00">${flag('total')}</label>
        <label class="${cls('date')}">Date<input type="date" data-scan="date" value="${esc(f.date)}">${flag('date')}</label>
        <label class="${cls('tax')}">Tax<input type="number" step="0.01" min="0" inputmode="decimal" data-scan="tax" value="${esc(f.tax)}" placeholder="0.00">${flag('tax')}</label>
        <label class="field">Invoice or receipt number<input type="text" data-scan="number" value="${esc(f.number)}" maxlength="40" autocomplete="off"></label>
      </div>
      <label class="${cls('category')}">Category<select data-scan="category"><option value="">Choose…</option>${cats}</select>${ST.how ? `<span class="scan-how">${esc(ST.how)}</span>` : ''}${flag('category')}</label>
      <label class="field">Paid from<select data-scan="from"><option value="">Choose…</option>
        ${paidFromAccounts().map(a => `<option value="${a.id}"${a.id === f.from ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}
        ${cash ? '' : `<option value="${CASH}"${f.from === CASH ? ' selected' : ''}>Cash (adds a Cash account)</option>`}
        <option value="${BILL}"${f.from === BILL ? ' selected' : ''}>Not paid yet (save as a bill)</option></select></label>
      ${f.from === BILL ? `<label class="field">Due date (if any)<input type="date" data-scan="due" value="${esc(f.due)}"></label><p class="small muted">A bill counts as an expense when you pay it.</p>` : ''}
      ${L.stores().length ? `<label class="field">Store<select data-scan="store">${L.storeOptions(f.store, 'The account’s store')}</select></label>` : ''}
      <label class="field">Description<input type="text" data-scan="note" value="${esc(f.note)}" maxlength="150"></label>
      ${f.items.length ? `<details class="scan-lines"><summary>${f.items.length} line${f.items.length === 1 ? '' : 's'} read</summary><ul>${f.items.map(i => `<li><span>${esc(i.description)}</span><span class="num">${money(i.amount)}</span></li>`).join('')}</ul></details>` : ''}
      ${ST.ask ? '' : dupBox}
      ${ST.error ? `<p class="neg" role="alert">${esc(ST.error)}</p>` : ''}
      <div class="scan-buttons">${ST.dup ? '' : `<button type="button" class="btn primary scan-big" data-act="scanSave">${f.from === BILL ? 'Save bill' : 'Save expense'}</button>`}
      <button type="button" class="link scan-link" data-act="scanRestart">Throw this one away</button></div></div>`;
  }
  function savedCard() {
    const s = ST.saved;
    if (s.auto && RC()) return RC().savedCard(s, head);
    return head('Saved', 'In ' + L.S.company) + `<div class="panel scan-box scan-done">
      <div class="scan-tick" aria-hidden="true">✓</div>
      <p class="scan-done-title" role="status">${s.what === 'bill' ? 'Bill saved.' : s.what === 'attached' ? 'Photo added to what was already there.' : 'Expense saved.'}</p>
      <p>${esc(s.vendor)} · ${money(s.total)}${s.category ? ' · ' + esc(s.category) : ''}</p>
      ${s.photo === 'saving' ? '<p class="muted"><span class="spin"></span>Keeping the photo…</p>' : s.photo === 'ok' ? '<p class="muted">The photo is kept with it, locked like your books.</p>' : s.photo === 'failed' ? `<p class="neg" role="alert">It is saved, but the photo was not: ${esc(s.photoError)}</p><button type="button" class="btn" data-act="scanPhotoRetry">Try the photo again</button>` : ''}
      <div class="scan-buttons"><button type="button" class="btn primary scan-big" data-act="scanAnother"${s.photo === 'saving' ? ' disabled' : ''}>Scan another</button>
      <button type="button" class="btn scan-big" data-act="scanView">${s.what === 'bill' ? 'See the bill' : 'See it'}</button>
      <button type="button" class="btn scan-big" data-act="scanDone">Done</button></div></div>`;
  }

  // Keep what is typed, so redrawing the screen never loses it
  function typed(e) {
    const el = e.target, k = el.dataset && el.dataset.scan;
    if (!k || !ST.form) return;
    ST.form[k] = el.value;
    ST.error = '';
    if (ST.flags[k]) { delete ST.flags[k]; el.closest('label')?.classList.remove('flagged'); document.getElementById('flag-' + k)?.remove(); }
    if (k === 'category') { ST.how = ''; el.closest('label')?.querySelector('.scan-how')?.remove(); ST.catPicked = true; }
    if (e.type !== 'change') return;
    if (ST.dup) { ST.dup = null; render(); return; }
    if (k === 'from') { render(); return; }
    // only the category is changed on the page: redrawing everything here would swallow a tap on Save
    if (k === 'vendor' && !ST.catPicked) {
      useSuggestion();
      const select = main.querySelector('[data-scan="category"]'), label = select && select.closest('label');
      if (!label) return;
      select.value = ST.form.category;
      label.querySelectorAll('.scan-how, .scan-flag').forEach(x => x.remove());
      label.classList.toggle('flagged', !!ST.flags.category);
      label.insertAdjacentHTML('beforeend', (ST.how ? `<span class="scan-how">${esc(ST.how)}</span>` : '') + flag('category'));
    }
  }
  main.addEventListener('input', typed);
  main.addEventListener('change', typed);

  window.LedgerScan = { ST, formOf, suggest, sameName, expense, expenses, paidFromAccounts, addExpense, scanDoc, storePhotos, finish, record, fillForm, top, show, reset, duplicates, cents, dayGap, BILL, merge };

  Object.assign(acts, {
    scanCamera: () => camera.click(),
    scanChoose: () => chooser.click(),
    scanRead: () => { ST.catPicked = false; void read(); },
    scanType: () => typeIt('Type it in below; the photo is kept with it.'),
    scanRestart: () => { reset(); top(); },
    scanRemove: b => { ST.pages.splice(Number(b.dataset.i), 1); if (!ST.pages.length) ST.step = 'start'; show(); },
    scanZoom: b => modal(`<img class="scan-full" src="${ST.pages[Number(b.dataset.i)]}" alt="Page"><div class="actions"><button class="btn" id="phClose">Close</button></div>`, card => { card.querySelector('#phClose').onclick = closeModal; }),
    scanSave: () => saveEntry(false),
    scanAnyway: () => saveEntry(true),
    scanNotDup: () => { ST.dup = null; ST.dupTitle = ''; show(); },
    scanAttach: b => attachTo(b.dataset.id),
    scanPhotoRetry: () => keepPhoto(ST.saved.ref),
    scanAnother: () => { reset(); top(); camera.click(); },
    scanDone: () => { reset(); L.go('dashboard'); },
    scanView: () => {
      const ref = ST.saved.ref, row = record(ref);
      reset();
      if (ref.bill) acts.businessOpenDoc({ dataset: { record: ref.bill } });
      else { L.go('register', { q: row ? row.payee : '', acct: 'all', range: 'all', from: '', to: '', uncat: false, store: 'all' }); }
    }
  });
})();
