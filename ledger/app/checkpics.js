/* Ledger Desk: checks need a picture before they are asked about. One card ("N checks need a picture"), in Do my books and in the
   AI chat, takes several PDF bank statements (or pictures of checks) at once. ONLY the check pictures are read from them: nothing is
   imported and no transaction is added, because those months are in the books already. The reading is checks.js, keeping the
   picture with its line is checkchat.js, which picture goes where is checkpics-rules.js. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, M = window.LedgerCheckPicRules, W = window.LedgerCheckWords;
  if (!L || !SV || !M || !W || !L.viewState.ai) return;
  const { C, esc, money, acc, toast } = L;
  const ST = L.viewState.ai, S = () => L.S, H = () => ST.h || {}, H2 = () => ST.h2 || {};
  const canEdit = () => SV.current().role !== 'view';
  const n_ = (n, w) => n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
  const MONTHS = 'January February March April May June July August September October November December'.split(' ');
  const monthName = k => MONTHS[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4);
  const listOf = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

  const api = window.LedgerCheckPics = { noPics: false, state: null };
  const watchers = [];
  api.watch = fn => watchers.push(fn);
  const changed = () => watchers.forEach(fn => fn());

  // no picture, and nothing read from one
  api.needs = t => !!t && !(t.att && t.att.length) && !t.checkRead;
  const nameOf = t => (C.isBankWording(t.payee) ? (t.checkRead || {}).payee || '' : t.payee);
  api.nameOf = nameOf;

  /* What may be suggested for a check: only what comes from the name read on it. A Bank Rule, that name's own past, or the AI's own
     reading of that name. Never anything from the bank's wording ("On-Us Check"). -> { catId, why, conf, from } or null */
  api.suggestFor = (t, name) => {
    name = name || nameOf(t);
    if (!t || !name || C.isBankWording(name)) return null;
    const read = t.checkRead || {}, as = Object.assign({}, t, { payee: name, memo: read.memo || '' });
    const ok = id => !!acc(id) && !acc(id).archived && L.allowedCat(t, id);
    const rule = C.matchRule(S().rules, as);
    if (rule && ok(rule.categoryId)) return { catId: rule.categoryId, why: 'Your Bank Rule “' + rule.match + '”', conf: 'high', from: 'rule' };
    const memo = L.memorized(), p = memo.past && memo.past.recall(as);
    if (p) return p.level !== 'split' && ok(p.catId) ? { catId: p.catId, why: 'You put ' + name + ' there before', conf: p.level === 'high' ? 'high' : 'medium', from: 'past' } : null;
    if (read.cat && read.conf !== 'low' && read.payee === name && ok(read.cat)) return { catId: read.cat, why: read.why || 'The AI’s reading of the check', conf: read.conf || 'medium', from: 'ai' };
    return null;
  };

  // per bank account, the months with waiting checks. list: transactions
  function monthRows(list) {
    const by = new Map();
    list.forEach(t => {
      const a = (acc(t.accountId) || {}).name || '', m = t.date.slice(0, 7);
      if (!by.has(a)) by.set(a, new Map());
      const x = by.get(a).get(m) || { need: 0, total: 0 };
      x.total++; if (api.needs(t)) x.need++;
      by.get(a).set(m, x);
    });
    return Array.from(by).sort((a, b) => a[0].localeCompare(b[0])).map(([name, months]) => ({ name, months: Array.from(months).sort((a, b) => a[0].localeCompare(b[0])) }));
  }
  api.monthsHtml = list => monthRows(list).map(a => `<div class="ckp-acct"><p class="ckp-name">${esc(a.name)}</p><ul class="ckp-months">${a.months.map(([m, x]) => (x.need
    ? `<li><span>${monthName(m)}</span><b>${n_(x.need, 'check')}</b></li>`
    : `<li class="ok"><span><i aria-hidden="true">✓</i> ${monthName(m)}</span><b>${x.total === 1 ? '1 check has its picture' : 'all ' + x.total + ' have pictures'}</b></li>`)).join('')}</ul></div>`).join('');

  // progress, what was found, and what went wrong
  api.statusHtml = () => {
    const P = api.state; if (!P) return '';
    if (P.busy) return `<p class="ckp-busy" role="status"><span class="spin" aria-hidden="true"></span><span>${esc(P.msg)}</span></p>`;
    return `<div class="ckp-report" role="status">${P.notes.map(n => `<p${n.bad ? ' class="bad"' : ''}>${esc(n.text)}</p>`).join('')}</div>`;
  };

  // ---------------- the files ----------------
  const isPdf = f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
  const isPic = f => /^image\/(jpe?g|png|webp|gif|bmp)$/.test(f.type) || /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name);
  const DOWN = /not connected|AI PC|offline|disconnected|busy|too long|timed? ?out|Server error 50\d|Failed to fetch|NetworkError/i;
  api.isDown = e => !!e && ([409, 429, 502, 503, 504].indexOf(e.status) >= 0 || DOWN.test(e.message || ''));

  async function statementInfo(f) {
    if (!window.LedgerPdfStatement) return null;
    try { return await window.LedgerPdfStatement.readStatement(f, await H2().pdfLib()); } catch (e) { return null; }
  }
  const bankAccounts = () => S().accounts.filter(a => a.type === 'asset' && !a.archived);
  const acctFor = info => {
    if (!info || !info.last4) return '';
    const hit = bankAccounts().filter(a => String(a.ofxId || '').replace(/\D/g, '').endsWith(info.last4) || a.name.includes(info.last4));
    return hit.length === 1 ? hit[0].id : '';
  };
  const bankName = info => (info && info.bankName ? info.bankName.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : '');

  // every money-out line of a bank account, as checkpics-rules wants it
  const isCheckLine = t => !!(t.checkNum || /\b(check|chk|ck)\b/i.test((t.payee || '') + ' ' + (t.origPayee || '')));
  const bookLines = () => L.live().filter(t => t.amount < 0 && (acc(t.accountId) || {}).type === 'asset')
    .map(t => ({ id: t.id, n: W.numberOf(t), amount: -t.amount, date: t.date, acct: t.accountId, check: isCheckLine(t), t }));

  /* A PDF dropped in the chat that is for months already in the books, with checks that wait for a picture: it is read for the
     pictures only, so nothing is offered to be imported twice. */
  api.isForWaiting = async f => {
    if (!isPdf(f) || !canEdit()) return false;
    const want = (ST.checksWaiting ? ST.checksWaiting() : []).filter(api.needs);
    if (!want.length) return false;
    const r = await statementInfo(f); if (!r || !r.txns || !r.txns.length) return false;
    const lines = L.live(), near = (a, b) => Math.abs(new Date(a) - new Date(b)) <= 4 * 864e5;
    const inBooks = r.txns.filter(x => lines.some(t => Math.abs(t.amount - x.amount) < 0.005 && near(t.date, x.date))).length;
    const has = r.txns.some(x => x.checkNum && want.some(t => W.numberOf(t) === M.num(x.checkNum) && Math.abs(t.amount - x.amount) < 0.005));
    return has && inBooks >= r.txns.length * 0.6;
  };

  // ---------------- reading ----------------
  let stopped = false, book = null;
  api.stop = () => { if (!api.state || !api.state.busy) return; stopped = true; api.state.msg = 'Stopping after this check…'; changed(); };
  api.clear = () => { if (api.state && !api.state.busy) api.state = null; };
  api.retry = () => { const P = api.state; if (P && !P.busy && P.again.length) api.add(P.again, P.from); };

  async function readOne(f, say, P) {
    if (isPic(f)) {
      say('reading the picture');
      const img = await H().shrink(f), r = await SV.post('/api/ai/check', { image: img });
      if (!r.checkNumber && !r.amount) { P.notes.push({ bad: true, text: f.name + ': I couldn’t find a check in this picture. Try a sharper one, straight on, with the whole check in it.' }); return []; }
      return [{ n: r.checkNumber || '', amount: r.amount || 0, date: r.date || '', yg: false, payee: r.payee || '', memo: r.memo || '', thumb: img, big: img, acct: '', file: f.name }];
    }
    say('opening it');
    const info = await statementInfo(f), R = {};
    await H2().readPdf(f, R, {
      stop: () => stopped,
      page: (p, of) => say('looking for checks, page ' + p + ' of ' + of),
      check: (i, of) => say('reading check ' + i + ' of ' + of),
      down: api.isDown
    });
    const out = (R.items || []).slice();
    if (R.down) { const e = new Error(R.down); e.status = 503; e.partial = out; throw e; }
    if (R.failed) { P.notes.push({ bad: true, text: f.name + ': ' + R.note }); return []; }
    // the scanned kind: the whole page is one picture, the checks are cut out of it
    for (const p of R.scannedPages || []) {
      if (stopped) break;
      say('looking for checks, page ' + p);
      let found;
      try { found = await H2().readScannedChecks(R.doc, p, x => say('reading check ' + x.n + ' of ' + x.of + ' on page ' + p), () => stopped, true); }
      catch (e) { e.partial = out; throw e; }
      found.forEach(c => { if (!out.some(x => M.num(x.n) === M.num(c.n) && Math.abs(x.amount - c.amount) < 0.005)) out.push(Object.assign({ yg: false }, c)); });
    }
    const acct = acctFor(info);
    if (!out.length && !stopped) {
      const bank = bankName(info);
      P.notes.push({ bad: true, text: f.name + ': no check pictures in this ' + (bank ? bank + ' ' : '') + 'statement. ' + (bank || 'Your bank') + ' may show them only on its website: open each check there, take a screenshot, and add the screenshots here (jpg or png).' });
    }
    return out.map(x => Object.assign(x, { acct, file: f.name }));
  }

  // files: several at once. from: 'db' (Do my books) or 'chat'
  api.add = async (files, from) => {
    files = Array.from(files || []);
    if (!files.length) return;
    if (!canEdit()) { toast('You can only view this company, so nothing can be added here.'); return; }
    if (api.state && api.state.busy) { toast('One moment, still reading the last files.'); return; }
    const P = api.state = { busy: true, from, msg: 'Starting…', notes: [], again: [], found: 0, matched: [] };
    stopped = false; book = L.S;
    const bad = files.filter(f => !isPdf(f) && !isPic(f)), good = files.filter(f => isPdf(f) || isPic(f));
    bad.forEach(f => P.notes.push({ bad: true, text: f.name + ': I can only read PDF statements and pictures (jpg or png) of checks here.' }));
    const off = why => { P.again = good; P.notes.push({ bad: true, text: why + ' Your files are kept here: ' + good.map(f => f.name).join(', ') + '.' }); };
    const end = () => { P.busy = false; changed(); };
    changed();
    if (!good.length) return end();
    let st = null; try { st = await H().status(); } catch (e) { /* off */ }
    if (!navigator.onLine || !(st && st.ok && st.hasVision)) { off('The AI computer is off or not ready, so I couldn’t read the pictures.'); return end(); }
    if (window.LedgerAI && !(await window.LedgerAI.ready())) { off('AI is turned off for this company, so I didn’t read the pictures.'); return end(); }

    const reads = [];
    for (let i = 0; i < good.length && !stopped && L.S === book; i++) {
      const f = good[i], say = what => { if (stopped) return; P.msg = 'File ' + (i + 1) + ' of ' + good.length + ': ' + what + '…'; changed(); };
      try { reads.push(...await readOne(f, say, P)); }
      catch (e) {
        reads.push(...(e.partial || []).map(x => Object.assign(x, { file: f.name })));
        if (api.isDown(e)) { const left = good.slice(i); P.again = left; P.notes.push({ bad: true, text: 'The AI computer stopped or is busy, so I couldn’t finish. Still to read: ' + left.map(x => x.name).join(', ') + '.' }); break; }
        P.notes.push({ bad: true, text: f.name + ': I couldn’t read it (' + e.message + ').' });
      }
    }
    if (L.S !== book) return end();
    if (stopped) P.notes.unshift({ text: 'Stopped. What I had read is kept.' });
    P.msg = 'Putting the pictures with your checks…'; changed();
    try { await place(P, reads); }
    catch (e) { P.notes.push({ bad: true, text: 'Something went wrong: ' + e.message }); P.again = good; }
    end();
  };

  async function place(P, reads) {
    const lines = bookLines(), m = M.match(reads, lines);
    const items = m.hits.map(h => {
      const r = h.read, t = h.line.t;
      return Object.assign({}, r, { tid: t.id, n: h.line.n || r.n, had: !!(t.att && t.att.length), warn: h.warn ? 'The picture looks like ' + money(r.amount) + ', but the bank paid ' + money(-t.amount) + '. Make sure it is the same check.' : '' });
    });
    const fresh = items.filter(x => !x.had), ask = fresh.filter(x => x.payee && L.isUncat(S().txns.find(t => t.id === x.tid)));
    if (ask.length && !stopped) { P.msg = 'Suggesting categories…'; changed(); await H2().suggestCats(ask); }
    if (L.S !== book) return;
    if (P.from === 'chat' && ST.addChecks) ST.addChecks(fresh); else if (ST.keepChecks) ST.keepChecks(fresh);
    if (ST.keepingChecks) await ST.keepingChecks();
    const byId = new Map(S().txns.map(t => [t.id, t]));
    const kept = fresh.filter(x => !api.needs(byId.get(x.tid)));
    P.found = kept.filter(x => L.isUncat(byId.get(x.tid))).length; P.matched = kept.map(x => x.tid);
    if (kept.length < fresh.length) P.notes.push({ bad: true, text: n_(fresh.length - kept.length, 'picture') + ' could not be kept with your books. Add the files again.' });

    // "March 2026: 16 of 16 checks found"
    const touched = new Set(items.map(x => { const t = byId.get(x.tid); return t.accountId + '|' + t.date.slice(0, 7); }));
    const many = new Set(Array.from(touched, k => k.split('|')[0])).size > 1;
    const said = Array.from(touched).sort((a, b) => a.split('|')[1].localeCompare(b.split('|')[1])).map(k => {
      const [a, month] = k.split('|');
      const all = bookLines().filter(l => l.acct === a && l.date.slice(0, 7) === month && l.check && (L.isUncat(l.t) || !api.needs(l.t)));
      return { text: (many ? (acc(a) || {}).name + ', ' : '') + monthName(month) + ': ' + all.filter(l => !api.needs(l.t)).length + ' of ' + n_(all.length, 'check') + ' found' };
    });
    P.notes.unshift(...said);
    items.filter(x => x.warn && !x.had).forEach(x => P.notes.push({ bad: true, text: 'Check ' + x.n + ': ' + x.warn }));
    const gone = Array.from(new Set(m.missing.filter(r => M.num(r.n)).map(r => M.num(r.n)))).sort((a, b) => a - b);
    if (gone.length) P.notes.push({ bad: true, text: (gone.length === 1 ? 'Check ' + gone[0] + ' is' : 'Checks ' + gone.join(', ') + ' are') + ' not in your books.' });
    const nameless = m.missing.filter(r => !M.num(r.n)).length;
    if (nameless) P.notes.push({ bad: true, text: n_(nameless, 'picture') + ' did not match any check in your books.' });
    if (m.unsure.length) P.notes.push({ bad: true, text: listOf(m.unsure.map(r => 'Check ' + (M.num(r.n) || money(r.amount)))) + ': your books have two that look the same, so I did not guess which one the picture is.' });
    if (!items.length && !reads.length && !P.notes.length) P.notes.push({ text: 'No checks were read.' });
  }

  // ---------------- the one file box, for both places (outside Do my books: that window has nothing to fill in) ----------------
  const input = document.createElement('input');
  input.type = 'file'; input.id = 'ckpIn'; input.multiple = true; input.hidden = true; input.accept = '.pdf,application/pdf,image/png,image/jpeg,.jpg,.jpeg,.png';
  document.body.appendChild(input);
  let from = 'db';
  api.choose = where => { from = where; input.click(); };
  input.addEventListener('change', () => { const f = Array.from(input.files); input.value = ''; api.add(f, from); });

  const css = document.createElement('style');
  css.textContent = `
  .ckp-acct{margin:10px 0}.ckp-name{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin:0 0 4px!important}
  .ckp-months{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:10px}
  .ckp-months li{display:flex;justify-content:space-between;gap:12px;padding:8px 12px;border-top:1px solid var(--line)}
  .ckp-months li:first-child{border-top:0}
  .ckp-months b{font-weight:600;text-align:right}
  .ckp-months li.ok{color:var(--muted)}.ckp-months li.ok b{font-weight:400}.ckp-months i{font-style:normal;color:var(--accent);font-weight:700}
  .ckp-busy{display:flex;gap:12px;align-items:center;font-size:17px;background:var(--accent-soft);border-radius:10px;padding:14px}
  .ckp-report{background:var(--panel-2);border-radius:10px;padding:10px 14px;margin:0 0 10px}
  .ckp-report:empty{display:none}
  .ckp-report p{margin:4px 0!important}.ckp-report p.bad{color:var(--warn)}
  .ckp-drop{outline:3px dashed var(--accent);outline-offset:-6px}
  .bk-card .ckp-go{display:block;width:100%;min-height:52px;font-size:16px;margin:10px 0 0}
  .bk-card .bk-btns .ckp-b{min-height:44px}`;
  document.head.appendChild(css);
})();
