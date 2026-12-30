/* Ledger Desk — small-business bookkeeping that runs on your PC. */
(function () {
  'use strict';
  const C = window.LedgerCore;
  const M = window.LedgerMerchants;
  const KEY = 'ledgerdesk-books-v1';
  const $ = s => document.querySelector(s);
  const main = $('#main');

  // ---------------- helpers ----------------
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtUSD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const money = n => fmtUSD.format(Math.round((n || 0) * 100) / 100 || 0).replace('-', '−');
  const r2 = n => Math.round(n * 100) / 100;
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => iso(new Date());
  const usDate = s => s ? s.slice(5, 7) + '/' + s.slice(8, 10) + '/' + s.slice(0, 4) : '';
  const monthKey = s => s.slice(0, 7);
  const monthLabel = k => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1).toLocaleString('en-US', { month: 'short', year: '2-digit' });

  function ranges() {
    const d = new Date(), y = d.getFullYear(), m = d.getMonth();
    return {
      thisMonth: ['This month', iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))],
      lastMonth: ['Last month', iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))],
      thisQuarter: ['This quarter', iso(new Date(y, Math.floor(m / 3) * 3, 1)), iso(new Date(y, Math.floor(m / 3) * 3 + 3, 0))],
      ytd: ['This year to date', y + '-01-01', iso(d)],
      thisYear: ['This year', y + '-01-01', y + '-12-31'],
      lastYear: ['Last year', (y - 1) + '-01-01', (y - 1) + '-12-31'],
      last12: ['Last 12 months', iso(new Date(y, m - 11, 1)), iso(new Date(y, m + 1, 0))],
      all: ['All dates', '', '']
    };
  }

  // ---------------- data ----------------
  const DEFAULT_ACCOUNTS = [
    ['Business Checking', 'asset', 'bank'],
    ['Opening Balance Equity', 'equity', 'other', 'obe'],
    ['Bank Deposits (not income)', 'liability', 'other', 'deposits'],
    ["Owner's Equity", 'equity', 'other'],
    ["Owner's Draw", 'equity', 'other'],
    ['Sales', 'income', 'other'],
    ['Interest Income', 'income', 'other'],
    ['Refunds & Credits', 'income', 'other'],
    ['Other Income', 'income', 'other'],
    ['Uncategorized Money In', 'equity', 'other', 'uncatIn'],
    ['Advertising & Marketing', 'expense', 'other'],
    ['Auto & Fuel', 'expense', 'other'],
    ['Bank & Card Fees', 'expense', 'other'],
    ['Contractors', 'expense', 'other'],
    ['Dining & Meals', 'expense', 'other'],
    ['Groceries', 'expense', 'other'],
    ['Insurance', 'expense', 'other'],
    ['Interest Paid', 'expense', 'other'],
    ['Office Supplies', 'expense', 'other'],
    ['Phone & Internet', 'expense', 'other'],
    ['Rent & Lease', 'expense', 'other'],
    ['Repairs & Maintenance', 'expense', 'other'],
    ['Shipping & Postage', 'expense', 'other'],
    ['Software & Subscriptions', 'expense', 'other'],
    ['Shopping', 'expense', 'other'],
    ['Travel', 'expense', 'other'],
    ['Utilities', 'expense', 'other'],
    ['Uncategorized Expense', 'expense', 'other', 'uncatOut']
  ];
  function freshBooks() {
    return {
      ver: 1, company: 'My Company', theme: 'system',
      accounts: DEFAULT_ACCOUNTS.map(([name, type, detail, sys]) => ({ id: uid(), name, type, detail, sys: sys || '' })),
      txns: [], rules: [], deleted: [], migr1: true, migr2: true, migr3: true, migr4: true
    };
  }
  // Desktop app: one file per company in Documents\Ledger Desk\Companies. Browser: localStorage.
  const FILE = window.ledgerFile || null;
  const SERVER = !!window.ledgerServer;
  const WHERE = SERVER ? 'on the Ledger Desk server' : 'on this PC';
  const CO = FILE && FILE.companies ? FILE.companies : null;
  let S = null, CUR = null, BASE = null; // BASE = the file text this page last read or wrote
  if (FILE) {
    try { BASE = FILE.load(); S = JSON.parse(BASE || 'null'); } catch (e) { S = null; }
    if (CO) CUR = CO.list().current;
  } else { try { S = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { S = null; } }
  if (!S || !Array.isArray(S.accounts)) { S = freshBooks(); if (FILE && FILE.defaultName) S.company = FILE.defaultName(); else if (CUR) S.company = CUR.replace(/\.json$/i, ''); }
  let saveFailed = false;
  // Change history and the month lock (history-rules.js, Dec 25 2026). SEEN = the books as they were saved last. Every change goes through save(),
  // so what changed is listed here for the history, and a change to money in a locked month is turned back here.
  const HR = window.LedgerHistoryRules || null;
  let SEEN = null, starting = true, passLock = false, notes = [], quietUntil = 0;
  const lockedOn = date => !!(S.lock && S.lock.through && date && date <= S.lock.through);
  function lockStops() {
    const bad = HR && SEEN && SEEN.lock && !passLock ? HR.locked(SEEN, S) : [];
    if (!bad.length) return false;
    const wanted = JSON.stringify(S), base = BASE;
    S = JSON.parse(BASE); migrate(); viewState.register.sel.clear(); notes = [];
    if (starting) return true;                    // something the program tried by itself while opening: just not done
    $('#toast').hidden = true; quietUntil = Date.now() + 600;                // the button's own "Saved" would not be true
    setTimeout(() => { updateBadge(); render(); lockSays(bad, wanted, base); }, 0);
    return true;
  }
  function lockSays(bad, wanted, base) {
    const owner = !SERVER || window.ledgerServer.current().role === 'owner', through = usDate(S.lock.through);
    const how = { new: 'would be added', gone: 'would be removed', changed: 'would change' };
    modal(`<h2>🔒 That month is locked</h2><p>The books are locked through <b>${through}</b>, so <b>nothing was saved</b>. This would touch ${bad.length === 1 ? 'a line' : bad.length + ' lines'} in the locked time:</p>
      <div class="table-wrap"><table class="lk-list"><tbody>${bad.slice(0, 6).map(x => `<tr><td class="num small">${usDate(x.date)}</td><td>${esc(x.name)}</td><td class="num">${x.cents == null ? '' : money(x.cents / 100)}</td><td class="small muted">${how[x.how]}</td></tr>`).join('')}</tbody></table></div>
      ${bad.length > 6 ? `<p class="small muted">and ${bad.length - 6} more</p>` : ''}
      <p class="small muted">${owner ? 'You can still save it. The history will show that it was changed after the month was locked.' : 'Ask the owner of these books to unlock the month if this has to change.'}</p>
      <div class="actions">${owner ? '<button class="btn" id="lkGo">Save it anyway</button>' : ''}<button class="btn primary" id="lkNo">Leave it as it was</button></div>`, card => {
      card.querySelector('#lkNo').onclick = () => { quietUntil = 0; closeModal(); }; card.querySelector('#lkNo').focus();
      const go = card.querySelector('#lkGo');
      if (go) go.onclick = () => {
        quietUntil = 0; closeModal();
        if (BASE !== base) { toast('The books changed in the meantime. Please make the change again.'); return; }
        S = JSON.parse(wanted); passLock = true; try { save(); } finally { passLock = false; }
        render(); toast('Saved in the locked month');
      };
    });
  }
  function save() {
    if (lockStops()) return false;
    try {
      const change = HR && SEEN ? HR.diff(SEEN, S) || (notes.length ? { at: Date.now(), n: {}, i: [] } : null) : null;
      if (change && notes.length) change.notes = notes;
      const text = JSON.stringify(S, null, 1);
      if (FILE) {
        const r = FILE.save(CUR, text, BASE, change);
        if (r && r.conflict) { BASE = null; adoptExternal(r.text); setTimeout(() => toast('The books were updated outside the app, so your last change was not saved. Please make it again. (A copy is in ' + (SERVER ? 'the Conflicts folder on the server' : 'Documents\\Ledger Desk\\Conflicts') + '.)'), 50); return false; }
        if (r === 'error' || r === 'wrong-company') throw new Error('save failed');
        BASE = text;
      } else localStorage.setItem(KEY, text);
      saveFailed = false; notes = []; if (HR) SEEN = HR.snap(S);
    }
    catch (e) { if (!saveFailed) toast('Could not save ' + WHERE + '. Use Company & Backup → Save backup file.'); saveFailed = true; return false; }
    updateBadge();
    return true;
  }
  const acc = id => S.accounts.find(a => a.id === id);
  const sysAcc = k => S.accounts.find(a => a.sys === k);
  const isUncat = t => { const a = acc(t.categoryId); return !a || a.sys === 'uncatIn' || a.sys === 'uncatOut'; };
  const uncatFor = amt => (amt < 0 ? sysAcc('uncatOut') : sysAcc('uncatIn')).id;
  const registers = withClearing => S.accounts.filter(a => (a.type === 'asset' || a.type === 'liability') && !a.archived && (withClearing || a.sys !== 'deposits'));
  const live = () => S.txns.filter(t => !t.ignored);
  const depAcc = () => sysAcc('deposits');
  // A deposit into a bank/asset account. These never count as income; income is recorded separately.
  const isBankDeposit = t => { const a = acc(t.accountId); return !!a && a.type === 'asset' && t.amount > 0; };
  // For register transactions use "Record income". Money coming into a bank or card account (deposits, refunds,
  // payments) is never income. QuickBooks history keeps whatever QuickBooks had.
  const noIncome = t => { const a = acc(t.accountId); return !!a && t.amount > 0 && t.source !== 'income' && t.source !== 'qb' && t.source !== 'opening' && (a.type === 'asset' || a.type === 'liability'); };
  const allowedCat = (t, catId) => { const c = acc(catId); return !!c && catId !== t.accountId && !((isBankDeposit(t) || noIncome(t)) && c.type === 'income'); };
  const defaultCat = t => isBankDeposit(t) ? depAcc().id : uncatFor(t.amount);
  // Deposits restored from QuickBooks may already be income (QuickBooks recorded them that way)
  const qbIncomeDeposit = t => t.source === 'qb' && isBankDeposit(t) && (acc(t.categoryId) || {}).type === 'income';
  // ---------------- stores: one company with several stores (like QuickBooks Locations) ----------------
  // S.stores = [{id, name}]. A bank/card account can have a home store (a.store); its transactions belong to that store
  // unless a transaction or a Bank Rule says otherwise (t.store). Companies without stores never see any of this.
  const stores = () => Array.isArray(S.stores) ? S.stores : [];
  const hasStores = () => stores().length > 0;
  const storeById = id => !!id && stores().find(s => s.id === id);
  const storeName = id => (storeById(id) || {}).name || '';
  const isRegAcc = a => !!a && (a.type === 'asset' || a.type === 'liability');
  function storeOf(t) {
    if (t.store && storeById(t.store)) return t.store;
    const a = acc(t.accountId); if (a && storeById(a.store)) return a.store;
    const c = acc(t.categoryId); if (isRegAcc(c) && storeById(c.store)) return c.store;
    return '';
  }
  const storeOptions = (selected, blankLabel) => `<option value="">${esc(blankLabel || 'No store')}</option>` + stores().map(x => `<option value="${x.id}"${x.id === selected ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
  // Which transactions a report or list shows for the store picked: 'all' (or 'cols') = every one, '' = no store, else one store
  const inStore = (t, pick) => pick == null || pick === 'all' || pick === 'cols' || !hasStores() ? true : storeOf(t) === pick;
  const journals = () => Array.isArray(S.journals) ? S.journals : [];
  const journalUses = id => journals().some(j => j.lines.some(line => line.accountId === id));
  const accountingRows = pick => live().concat(journals()).filter(entry => inStore(entry, pick));
  const tkey = t => t.accountId + '|' + (t.fitid ? 'f:' + t.fitid : 'k:' + t.date + '|' + t.amount + '|' + (t.origPayee || t.payee));
  function migrate() {
    if (!sysAcc('deposits')) S.accounts.push({ id: uid(), name: 'Bank Deposits (not income)', type: 'liability', detail: 'other', sys: 'deposits' });
    S.deleted = S.deleted || []; S.rules = S.rules || [];
    // Dec 23 2026: categories made from a question in Do my books were saved with a kind that does not exist, so reports left them out
    S.accounts.forEach(a => { if (['asset', 'liability', 'equity', 'income', 'expense'].includes(a.type)) return; const R = window.LedgerDoBooksRules, std = R && R.standard(a.name); a.type = std ? std[1] : /owner|equity|\bdraw\b|capital/i.test(a.name) ? 'equity' : 'expense'; });
    // Money in that hasn't been categorized is never income
    const ui = sysAcc('uncatIn'); if (ui && ui.type === 'income') { ui.type = 'equity'; if (ui.name === 'Uncategorized Income') ui.name = 'Uncategorized Money In'; }
    if (!S.migr1) {
      S.txns.forEach(t => { const c = acc(t.categoryId); if (isBankDeposit(t) && c && c.type === 'income' && t.source !== 'income') t.categoryId = depAcc().id; });
      S.migr1 = true;
    }
    if (!S.migr2) { S.migr2 = true; S.pendingSmart = true; }
    // Deposits, refunds and card payments that ended up in an income category go back out (income is recorded by hand)
    if (!S.migr3) {
      S.migr3 = true; let n = 0;
      S.txns.forEach(t => { const c = acc(t.categoryId); if (c && c.type === 'income' && noIncome(t) && !t.ignored) { t.categoryId = defaultCat(t); t.why = 'Moved out of ' + c.name + ': money coming in is not income'; n++; } });
      if (n) setTimeout(() => toast(n + ' deposit' + (n === 1 ? ' was' : 's were') + ' under an income category and ' + (n === 1 ? 'was' : 'were') + ' moved out. Use "Record income" to recognize income from bank deposits.'), 1500);
    }
    // Lines from bank files whose name is only the bank's wording get the real name from their memo (never lines typed or renamed by hand)
    if (!S.migr4) {
      S.migr4 = true; let n = 0;
      S.txns.forEach(t => { if (/^(qbo|pdf|csv)$/.test(t.source || 'qbo') && nameFromMemo(t)) n++; });
      if (n) setTimeout(() => toast(n + ' line' + (n === 1 ? ' now shows' : 's now show') + ' who was paid instead of the bank\'s wording. The name was in the memo; the bank\'s text is still under it.'), 1800);
    }
  }
  const sortAccs = list => list.slice().sort((a, b) => a.name.localeCompare(b.name));
  const TYPE_LABEL = { asset: 'Bank & assets', liability: 'Credit cards & loans', equity: 'Equity', income: 'Income', expense: 'Expenses' };
  const DETAIL_LABEL = { bank: 'Bank', credit: 'Credit card', loan: 'Loan', other: '' };

  function applyTheme() {
    const r = document.documentElement;
    if (S.theme === 'light' || S.theme === 'dark') r.setAttribute('data-theme', S.theme); else r.removeAttribute('data-theme');
    $('#brandCo').textContent = S.company || 'My Company';
    document.title = 'Ledger Desk · ' + (S.company || 'My Company');
    const top = $('#coName'); if (top) top.textContent = S.company || 'My Company';   // the company button at the top (companies.js)
  }

  // ---------------- companies (desktop app) ----------------
  // Each company has its own books file. Switching saves this one, then the window reloads with the other.
  function otherCompanyFor(ofxId) {
    if (!CO || !ofxId) return null;
    const hit = CO.list().list.find(c => c.file !== CUR && c.ofxIds.indexOf(String(ofxId)) >= 0);
    return hit ? hit.name : null;
  }
  function fillCompanies() {
    if (!CO) return;
    const { list } = CO.list();
    const opts = list.map(c => `<option value="${esc(c.file)}"${c.file === CUR ? ' selected' : ''}>${esc(c.file === CUR && (!c.role || c.role === 'owner') ? S.company : c.name)}</option>`);
    if (!list.some(c => c.file === CUR)) opts.unshift(`<option value="${esc(CUR)}" selected>${esc(S.company)}</option>`);
    $('#coSel').innerHTML = opts.join('') + '<option value="__new">+ Add a company…</option>';
    $('#coPick').hidden = false;
    $('#brandCo').hidden = true;
  }
  function addCompanyModal() {
    modal(`<h2>Add a company</h2><p class="muted small" style="margin-top:0">Each company gets its own separate books: accounts, transactions, rules and reports.</p>
      <label class="field">Company name<input type="text" id="mCoName" maxlength="80"></label>
      <p class="small" style="margin:10px 0 0"><button class="link" id="mQB">Restore a company from QuickBooks instead</button></p>
      <div class="actions"><button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mSave">Add company</button></div>`, card => {
      card.querySelector('#mQB').onclick = () => { closeModal(); fillCompanies(); go('qb'); };
      card.querySelector('#mCancel').onclick = () => { closeModal(); fillCompanies(); };
      const go2 = () => {
        const name = card.querySelector('#mCoName').value.trim();
        if (!name) { toast('Type the company name'); return; }
        if (CO.list().list.some(c => c.name.toLowerCase() === name.toLowerCase())) { toast(name + ' already exists'); return; }
        const fb = freshBooks(); fb.company = name; fb.theme = S.theme;
        const file = CO.create(name, JSON.stringify(fb, null, 1));
        if (!file) { toast('Could not create the company file'); return; }
        save(); closeModal(); CO.switchTo(file);
      };
      card.querySelector('#mSave').onclick = go2;
      card.querySelector('#mCoName').addEventListener('keydown', e => { if (e.key === 'Enter') go2(); });
    });
  }
  function onCompanyPick(e) {
    const v = e.target.value;
    if (v === '__new') { addCompanyModal(); return; }
    if (v === CUR) return;
    save(); CO.switchTo(v);
  }

  // ---------------- toast & modal ----------------
  let toastTimer;
  function toast(msg, actionLabel, fn) {
    if (Date.now() < quietUntil) return;   // the change was turned back by the month lock
    const el = $('#toast');
    el.innerHTML = esc(msg) + (actionLabel ? ' <button class="link" id="toastAct" style="color:inherit;margin-left:10px;font-weight:600">' + esc(actionLabel) + '</button>' : '');
    el.hidden = false;
    if (actionLabel) $('#toastAct').addEventListener('click', () => { el.hidden = true; fn(); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, actionLabel ? 9000 : 3500);
  }
  function modal(html, onReady) {
    $('#modalCard').innerHTML = html;
    $('#modal').hidden = false;
    const first = $('#modalCard').querySelector('input,select,button');
    if (first) first.focus();
    if (onReady) onReady($('#modalCard'));
  }
  function closeModal() { $('#modal').hidden = true; $('#modalCard').innerHTML = ''; }
  $('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });
  function confirmBox(title, text, okLabel, danger) {
    return new Promise(res => {
      modal('<h2>' + esc(title) + '</h2><p class="muted">' + esc(text) + '</p><div class="actions"><button class="btn" id="cNo">Cancel</button><button class="btn primary" id="cYes"' + (danger ? ' style="background:var(--neg);border-color:var(--neg)"' : '') + '>' + esc(okLabel) + '</button></div>', card => {
        card.querySelector('#cNo').onclick = () => { closeModal(); res(false); };
        card.querySelector('#cYes').onclick = () => { closeModal(); res(true); };
      });
    });
  }

  function downloadFile(name, text, type) {
    const blob = new Blob([text], { type: type || 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  const csvCell = v => { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const toCSV = rows => rows.map(r => r.map(csvCell).join(',')).join('\r\n');

  // ---------------- category <select> ----------------
  function catOptions(selected, excludeId, deposit, hideIncome) {
    const order = ['expense', 'income', 'liability', 'asset', 'equity'];
    return '<option value="__new">+ New category…</option>' + order.map(type => {
      if ((deposit || hideIncome) && type === 'income') return '';
      const list = sortAccs(S.accounts.filter(a => a.type === type && a.id !== excludeId && !a.archived && (a.sys !== 'deposits' || deposit || a.id === selected)));
      if (!list.length) return '';
      return '<optgroup label="' + TYPE_LABEL[type] + '">' + list.map(a =>
        '<option value="' + a.id + '"' + (a.id === selected ? ' selected' : '') + '>' + esc(a.name) + '</option>').join('') + '</optgroup>';
    }).join('');
  }
  // "+ New category…" in any category list: make the category right there, then pick it (no trip to Chart of Accounts)
  document.addEventListener('focusin', e => { const el = e.target; if (el && el.tagName === 'SELECT' && el.value !== '__new') el.dataset.prev = el.value; }, true);
  document.addEventListener('change', e => {
    const sel = e.target; if (!sel || sel.tagName !== 'SELECT' || sel.value !== '__new' || sel.id === 'coSel') return;   // the company list has its own "+ Add a company…"
    e.stopImmediatePropagation();
    const prev = sel.dataset.prev && sel.dataset.prev !== '__new' ? sel.dataset.prev : '';
    sel.value = prev; if (sel.value !== prev) sel.selectedIndex = -1;
    newCategoryBox(sel);
  }, true);
  function newCategoryBox(sel) {
    const old = document.getElementById('ncBox'); if (old) old.remove();
    const canIncome = !!sel.querySelector('optgroup[label="' + TYPE_LABEL.income + '"]');
    const box = document.createElement('div'); box.id = 'ncBox'; box.className = 'nc-wrap';
    box.innerHTML = `<div class="nc-card" role="dialog" aria-label="New category"><h2 style="margin:0 0 4px">New category</h2>
      <p class="small muted" style="margin:0 0 10px">It's added to your Chart of Accounts and picked here right away.</p>
      <label class="field">Name<input type="text" id="ncName" maxlength="80" placeholder="e.g. Pool Supplies, or HOTEL SUPPLY:LAUNDRY"></label>
      <label class="field" style="margin-top:8px">Type<select id="ncType"><option value="expense">Expense</option>${canIncome ? '<option value="income">Income</option>' : ''}<option value="equity">Equity (owner's money, transfers)</option></select></label>
      <p class="small" id="ncErr" style="color:var(--neg);min-height:16px;margin:6px 0 0"></p>
      <div class="actions"><button class="btn" id="ncCancel">Cancel</button><button class="btn primary" id="ncSave">Add and use it</button></div></div>`;
    document.body.appendChild(box);
    const name = box.querySelector('#ncName'); name.focus();
    const close = () => { box.remove(); try { sel.focus(); } catch (e) {} };
    const make = () => {
      const n = name.value.trim().replace(/\s*:\s*/g, ':'), type = box.querySelector('#ncType').value;
      if (!n) { box.querySelector('#ncErr').textContent = 'Type a name.'; name.focus(); return; }
      const same = S.accounts.find(a => a.name.toLowerCase() === n.toLowerCase());
      let a = same;
      if (same && same.archived) { box.querySelector('#ncErr').textContent = n + ' already exists (hidden). Use another name.'; return; }
      if (!a) { a = { id: uid(), name: n, type, detail: 'other', sys: '' }; S.accounts.push(a); save(); }
      if (!sel.querySelector('option[value="' + a.id + '"]')) {
        let grp = sel.querySelector('optgroup[label="' + TYPE_LABEL[a.type] + '"]');
        if (!grp) { grp = document.createElement('optgroup'); grp.label = TYPE_LABEL[a.type]; sel.appendChild(grp); }
        const o = document.createElement('option'); o.value = a.id; o.textContent = a.name; grp.appendChild(o);
      }
      box.remove();
      sel.value = a.id; sel.dataset.prev = a.id;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      toast(same ? a.name + ' already existed, so it was picked' : a.name + ' added and picked');
    };
    box.querySelector('#ncCancel').onclick = close;
    box.querySelector('#ncSave').onclick = make;
    box.addEventListener('mousedown', e => { if (e.target === box) close(); });
    box.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); make(); } if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  }
  function registerOptions(selected, withAll) {
    return (withAll ? '<option value="all">All accounts</option>' : '') +
      sortAccs(registers(withAll)).map(a => '<option value="' + a.id + '"' + (a.id === selected ? ' selected' : '') + '>' + esc(a.name) + '</option>').join('');
  }

  // ---------------- categorization (rules → memorized payees → uncategorized) ----------------
  // A bank's general wording is not a payee ("On-Us Check", "POS Purchase", "CHECK 1234"): see C.isBankWording in core.js.
  const isBankWording = C.isBankWording;
  // The bank's wording in the name and the real name after it in the memo: the line takes the real name (C.realPayee). The bank's own
  // name is kept in origPayee, which is also what duplicate checks go by (tkey), so the same statement is still recognised later.
  const nameFromMemo = t => { if (t.origPayee && t.origPayee !== t.payee) return false; const n = C.realPayee(t.payee, t.memo); if (!n) return false; t.origPayee = t.payee; t.payee = n; return true; };
  // "Same as before for this payee": the category of the newest line with that payee. Not remembered at all: a bank's general wording
  // (above), and a payee whose lines went to three or more different categories. Otherwise one click on Auto-categorize, or the next
  // import, sends hundreds of unrelated lines to one category.
  function memorized() {
    const map = {}, cats = {};
    S.txns.forEach(t => { if (isUncat(t) || t.ignored || isBankWording(t.payee) || isFiledCardPay(t) || govOf(t.payee)) return; const k = C.normPayee(t.payee); map[k] = t.categoryId; (cats[k] = cats[k] || new Set()).add(t.categoryId); });
    Object.keys(cats).forEach(k => { if (cats[k].size >= 3) delete map[k]; });
    if (window.LedgerDoBooksRules) Object.defineProperty(map, 'past', { value: learned() });   // everything filed before (dobooks-rules.js)
    return map;
  }
  // A tax office or another government payee (payeeclean.js). The numbers and names a bank adds change every time, and the first two
  // words ("CA DEPT", "TN STATE") are shared with others, so what was filed before is remembered by the agency itself.
  const govOf = p => (window.LedgerPayee ? window.LedgerPayee.gov(p) : null);
  // Has this person said "sort new transactions by myself" (autobooks.js)?
  const saidYes = () => !!((S.auto || {}).by || {})[((window.ledgerServer || {}).me || {}).username];
  // the first two words of "Zelle payment to ..." are the same for everybody who is paid: there the whole name counts
  const APP_PAY = /\b(zelle|venmo|cash ?app|apple cash)\b/i;
  const payeeKey = p => { const g = govOf(p); return g ? 'gov:' + g.agency + ':' + g.what : saidYes() && APP_PAY.test(p) ? 'app:' + String(p).toLowerCase().replace(/[^a-z]+/g, ' ').trim() : C.normPayee(p); };
  function learned() {
    const P = window.LedgerPayee;
    return window.LedgerDoBooksRules.learn(S, { norm: payeeKey, simKey: similarKey, skip: t => isBankWording(t.payee) || isFiledCardPay(t),
      risky: t => window.LedgerDoBooksRules.loanish(t.payee) || (!!P && ['person', 'p2p', 'check', 'tax'].indexOf(P.clean(t.payee, { own: [S.company] }).skip) >= 0) });
  }
  // Credit card payments (cardpay.js). Which bank or card one goes with is decided there, so it is not remembered by payee.
  const CP = window.LedgerCardPay;
  const canEdit = () => !window.ledgerServer || !window.ledgerServer.current || window.ledgerServer.current().role !== 'view';
  const isFiledCardPay = t => { if (!CP) return false; const a = acc(t.accountId), c = acc(t.categoryId); return !!c && (CP.isCard(c) || CP.isBank(c) || (!!t.cardAuto && t.cardAuto.to === c.id)) && CP.isCardPay(t, a); };
  function cardPay() {
    if (!CP || !canEdit()) return { matched: 0, filed: 0, changed: false, hold: new Set() };
    const r = CP.run(S); if (r.changed) save(); return r;
  }
  // what a line is filed under, in words: a card payment still waiting for an answer is never "Uncategorized Money In"
  const catLabel = t => { const w = CP && CP.waiting(t, S); return w ? 'Card payment: which ' + w + '?' : (acc(t.categoryId) || {}).name; };
  // Order: your rules → payees you've categorized before → built-in merchant directory → bank's business type / codes
  const catByName = n => S.accounts.find(a => !a.archived && a.name.toLowerCase() === String(n).toLowerCase() && (a.type === 'expense' || a.type === 'income'));
  function autoCategorize(t, memo) {
    delete t.why;
    const r = C.matchRule(S.rules, t);
    if (r && allowedCat(t, r.categoryId)) { if (r.rename) t.payee = r.rename; if (storeById(r.store)) t.store = r.store; t.categoryId = r.categoryId; t.why = 'Your rule: “' + r.match + '”'; return 'rule'; }
    const R = window.LedgerDoBooksRules;
    let past = memo.past && memo.past.recall(t);
    const fee = !!R && R.isFee(t);   // a bank's own fee is a bank fee, never the payee's category
    if (past && fee && !/fee|charge|bank/i.test((acc(past.catId) || {}).name || '')) past = null;
    // never a big purchase into an asset account by itself
    const bigAsset = a => saidYes() && !!R && t.amount < -R.BIG && !!a && a.type === 'asset' && a.detail !== 'bank';
    if (past) {
      if (past.level === 'high' && allowedCat(t, past.catId) && !bigAsset(acc(past.catId))) { t.categoryId = past.catId; t.why = past.why; return 'memo'; }
      // used in more than one way, or much bigger than usual: the person says. Once they let it sort by itself, one line alone is not enough either.
      if (past.level !== 'medium' || Object.values((S.auto || {}).by || {}).some(Boolean)) { t.categoryId = defaultCat(t); return ''; }
    }
    const g = t.amount < 0 ? govOf(t.payee) : null, gc = g && g.cat && S.smartCats !== false ? catByName(g.cat) : null;
    if (gc && allowedCat(t, gc.id)) { t.categoryId = gc.id; t.why = g.agency + ': ' + g.what.toLowerCase(); return 'smart'; }
    // For a person who said yes, "the newest line's category" is not used: it may be one the program filed and nobody confirmed.
    const m = saidYes() || fee || isBankWording(t.payee) || govOf(t.payee) ? null : memo[C.normPayee(t.payee)];
    if (m && allowedCat(t, m)) { t.categoryId = m; t.why = 'Same as before for this payee'; return 'memo'; }
    const moneyIn = t.amount > 0;
    if (S.smartCats !== false && !isBankDeposit(t) && !(moneyIn && M.looksLikeTransfer(t.payee, t.memo))) {
      const hit = M.lookup(t.payee, t.memo, t.sic);
      const c = hit && catByName(hit.category);
      if (c && allowedCat(t, c.id)) { t.categoryId = c.id; t.why = hit.why; return 'smart'; }
    }
    t.categoryId = defaultCat(t);
    return '';
  }
  // categorized as a statement comes in: for a person who said yes it is marked like what the run files (the history reads it)
  function autoSort(t, memo) {
    const how = autoCategorize(t, memo);
    if (how && saidYes()) {
      t.auto = { cat: t.categoryId, why: t.why || '', src: how === 'rule' ? 'rule' : how === 'memo' ? 'past' : 'list', at: Date.now(), run: 'import', conf: 'high' };
      if (t.amount < -window.LedgerDoBooksRules.BIG) t.auto.big = true;
    }
    return how;
  }
  function smartCategorizeExisting() {
    const memo = memorized(); let n = 0;
    S.txns.forEach(t => {
      if (t.ignored || t.source === 'income' || t.source === 'opening' || !isUncat(t) || lockedOn(t.date)) return;
      if (autoSort(t, memo)) n++;
    });
    return n;
  }

  // the person said what some lines are: "sort by myself" learns it at once (autobooks.js, loaded after this)
  const learnt = ids => (window.LedgerAutoBooks ? window.LedgerAutoBooks.learn(ids) : null);

  // ---------------- navigation ----------------
  let view = 'accounts';   // the owner wants Chart of Accounts first when Ledger Desk opens
  const views = {};
  function go(v, opts) {
    if (!Object.hasOwn(views, v)) return;
    if (window.ledgerScanGo) window.ledgerScanGo();   // a finished scan is cleared when you move on (scan.js)
    view = v;
    if (v !== 'register') viewState.register.ai = false;   // "Done by the AI" is a filter for the visit, not for good
    setMobileMenu(false);
    document.querySelectorAll('#nav [data-view], #mobileNav [data-mobile-view]').forEach(b => {
      const active = (b.dataset.view || b.dataset.mobileView) === v;
      b.classList.toggle('on', active);
      if (active) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if (opts) Object.assign(viewState[v] || {}, opts);
    render();
    main.scrollTop = 0;
  }
  function render() { applyTheme(); main.innerHTML = views[view](); if (afterRender[view]) afterRender[view](); }
  const afterRender = {};
  const shell = $('.shell'), navToggle = $('#navToggle'), navBackdrop = $('#navBackdrop');
  function setMobileMenu(open) {
    shell.classList.toggle('nav-open', open);
    $('.workspace').inert = open;
    navToggle.setAttribute('aria-expanded', String(open));
    navBackdrop.hidden = !open;
  }
  navToggle.onclick = () => {
    const open = navToggle.getAttribute('aria-expanded') !== 'true';
    setMobileMenu(open);
    if (open) ($('#nav [aria-current="page"]') || $('#nav [data-view]'))?.focus();
  };
  navBackdrop.onclick = () => { setMobileMenu(false); navToggle.focus(); };
  $('#nav').addEventListener('click', e => {
    const button = e.target.closest('button[data-view]');
    if (!button) return;
    const wasMobile = !navBackdrop.hidden;
    go(button.dataset.view);
    if (wasMobile) main.focus();
  });
  $('#mobileNav').addEventListener('click', e => {
    const button = e.target.closest('button[data-mobile-view]');
    if (button) go(button.dataset.mobileView);
  });
  matchMedia('(max-width: 760px)').addEventListener('change', () => setMobileMenu(false));
  function updateBadge() {
    const n = live().filter(isUncat).length;
    const b = $('#uncatBadge'); b.hidden = !n; b.textContent = n;
  }

  const REPORT_TABS = [
    ['pl', 'Profit & Loss'], ['bs', 'Balance Sheet'], ['trial', 'Trial Balance'], ['ledger', 'General Ledger'],
    ['spend', 'Spending by Category'], ['trend', 'Monthly Trend'], ['detail', 'Account Detail'],
  ];
  const viewState = {
    dashboard: { range: 'thisMonth' },
    register: { acct: 'all', q: '', range: 'all', from: '', to: '', uncat: false, limit: 300, sel: new Set(), store: 'all' },
    reports: { tab: 'pl', range: 'ytd', from: '', to: '', detailAcct: '', ledgerAcct: '', store: 'all' },
    import: { pending: null, waiting: [], scan: null }
  };

  const search = $('#quickSearch'), searchTrigger = $('#workspaceSearch');
  const searchQuery = $('#quickQuery'), searchResults = $('#quickResults');
  let searchChoices = [];
  function filterQuickSearch() {
    const query = searchQuery.value.trim();
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const pages = [...document.querySelectorAll('#nav button[data-view]')].map(button => ({
      label: button.childNodes[0]?.textContent.trim() || button.textContent.trim(), kind: 'Page', run: () => button.click(),
    }));
    const reports = REPORT_TABS.map(([tab, label]) => ({ label, kind: 'Report', run: () => go('reports', { tab }) }));
    const accounts = query ? sortAccs(S.accounts.filter(a => !a.archived)).map(a => ({
      label: a.name, kind: 'Account', run: () => go('reports', { tab: 'ledger', ledgerAcct: a.id, store: 'all' }),
    })) : [];
    searchChoices = [...pages, ...reports, ...accounts].filter(item =>
      terms.every(term => (item.label + ' ' + item.kind).toLowerCase().includes(term))).slice(0, query ? 12 : 8);
    if (query) searchChoices.push({ label: 'Search transactions for “' + query + '”', kind: 'Transactions', run: () => {
      viewState.register.sel.clear();
      go('register', { q: query, acct: 'all', range: 'all', from: '', to: '', store: 'all', uncat: false, showIgn: false, limit: 300 });
    } });
    searchResults.innerHTML = searchChoices.map((item, i) =>
      `<button type="button" data-jump="${i}"><span>${esc(item.label)}</span><small>${item.kind}</small></button>`).join('');
  }
  function openQuickSearch() {
    if (search.open || !$('#modal').hidden || $('#ncBox')) return;
    setMobileMenu(false);
    searchQuery.value = '';
    filterQuickSearch();
    search.showModal();
    searchQuery.focus();
  }
  function useSearchChoice(button) {
    const item = searchChoices[Number(button.dataset.jump)];
    if (!item) return;
    search.close();
    item.run();
    main.focus();
  }
  searchTrigger.disabled = false;
  searchTrigger.onclick = openQuickSearch;
  $('#quickClose').onclick = () => search.close();
  searchQuery.oninput = filterQuickSearch;
  searchResults.onclick = e => {
    const button = e.target.closest('[data-jump]');
    if (button) useSearchChoice(button);
  };
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target === searchQuery && searchResults.firstElementChild) {
      e.preventDefault();
      useSearchChoice(searchResults.firstElementChild);
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const items = [searchQuery, ...searchResults.children];
      const index = items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1);
      if (items[index]) { e.preventDefault(); items[index].focus(); }
    }
  });

  function sampleBanner() {
    if (!S.accounts.some(a => a.sample)) return '';
    return '<div class="notice">You are looking at <b>sample data</b>. <button class="link" data-act="clearSample">Remove sample data</button> before importing your own statements.</div>';
  }

  // ======================= DASHBOARD =======================
  const PERIODS = ['thisMonth', 'lastMonth', 'thisQuarter', 'ytd', 'last12'];
  // The figures on the Dashboard (the phone home screen in phone.js shows the same ones)
  function dashboardData() {
    const range = viewState.dashboard.range, R = ranges();
    const [period, from, end] = R[range], asOf = today();
    const to = end < asOf ? end : asOf, transactions = live();
    const entries = accountingRows();
    const all = C.debits(entries, { to: asOf }), periodTotals = C.debits(entries, { from, to });
    const { ti: inc, te: exp, net } = plData(from, to, entries);
    let cards = 0, bank = 0;
    S.accounts.forEach(a => {
      if (a.type === 'liability' && a.sys !== 'deposits') cards += C.natural(a, all[a.id]);
      if (a.type === 'asset') bank += C.natural(a, all[a.id]);

    });
    const uncat = transactions.filter(isUncat).length;
    const spend = S.accounts.filter(a => a.type === 'expense').map(a => ({ a, v: C.natural(a, periodTotals[a.id]) })).filter(x => x.v > 0).sort((x, y) => y.v - x.v).slice(0, 6);
    const recent = transactions.filter(t => t.date >= from && t.date <= to).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
    return { range, R, period, from, to, inc, exp, net, cards, bank, uncat, spend, recent, all, periods: PERIODS };
  }
  const aiCard = () => (viewState.ai && viewState.ai.card ? viewState.ai.card() : '');   // "Ask the AI bookkeeper" (ai.js)
  views.dashboard = () => {
    if (!S.txns.length && !journals().length) return aiCard() + onboarding();
    const { range, R, period, from, to, inc, exp, net, cards, bank, uncat, spend, recent, all } = dashboardData();
    const maxS = spend.length ? spend[0].v : 1;
    const periodOptions = PERIODS;
    return aiCard() + sampleBanner() + `
    <div class="page-head"><div><h1>Dashboard</h1><p class="sub">${esc(S.company)}</p></div>
      <div class="toolbar" style="margin:0"><button class="btn primary scan-cta" data-act="goto" data-v="scan">Scan a bill or receipt</button><button class="btn" data-act="goto" data-v="import">Import statement</button><button class="btn" data-act="newIncome">Record income</button><button class="btn primary" data-act="newTxn">Add transaction</button></div></div>
    <div class="dashboard-heading"><h2>Financial overview</h2><select data-change="dashRange" aria-label="Dashboard period">${periodOptions.map(key =>
      `<option value="${key}"${key === range ? ' selected' : ''}>${R[key][0]}</option>`).join('')}</select></div>
    <div class="grid dashboard-summary">
      <div class="panel kpi"><div class="lbl">Income</div><div class="val">${money(inc)}</div></div>
      <div class="panel kpi"><div class="lbl">Expenses</div><div class="val">${money(exp)}</div></div>
      <div class="panel kpi"><div class="lbl">Net income</div><div class="val ${net < 0 ? 'neg' : 'pos'}">${money(net)}</div></div>
    </div>
    ${window.ledgerDeskApp?.businessSummary?.(from, to) || ''}
    <div class="grid kpis">
      <div class="panel kpi"><div class="lbl">Owed on cards & loans</div><div class="val">${money(cards)}</div></div>
      <div class="panel kpi"><div class="lbl">Bank & assets</div><div class="val">${money(bank)}</div></div>
      <button type="button" class="panel kpi kpi-action" data-act="openClearing"><div class="lbl">Deposits not recorded as income</div><div class="val">${money(C.natural(depAcc(), all[depAcc().id]))}</div></button>
      ${uncat ? `<button type="button" class="panel kpi kpi-action attn" data-act="reviewUncat"><div class="lbl">Needs a category</div><div class="val">${uncat}</div><div class="small">Review now →</div></button>` : `<div class="panel kpi"><div class="lbl">Needs a category</div><div class="val pos">0</div></div>`}
    </div>
    <div class="grid two">
      <div class="panel chart"><div class="page-head" style="margin:0 0 8px"><h2 style="margin:0">Income vs. expenses · ${period}</h2>
        <div class="legend"><span><i style="background:var(--bar-a)"></i>Income</span><span><i style="background:var(--bar-b)"></i>Expenses</span></div></div>
        ${monthlyChart(12, from, to)}</div>
      <div class="panel"><h2>Top spending · ${period}</h2>
        ${spend.length ? spend.map(x => `<div class="hbar"><span>${esc(x.a.name)}</span><span class="num">${money(x.v)}</span><div class="track"><div class="fill" style="width:${(x.v / maxS * 100).toFixed(1)}%"></div></div></div>`).join('') : '<p class="muted">No expenses recorded for this period.</p>'}
      </div>
    </div>
    <div class="panel" style="margin-top:16px"><div class="page-head" style="margin:0 0 6px"><h2 style="margin:0">Recent transactions</h2><button class="link" data-act="goto" data-v="register">View all</button></div>
      <div class="table-wrap"><table><thead><tr><th>Date</th><th>Payee</th><th>Account</th><th>Category</th><th class="num">Amount</th></tr></thead><tbody>
      ${recent.length ? recent.map(t => `<tr><td class="num small">${usDate(t.date)}</td><td class="payee">${esc(t.payee)}</td><td><span class="chip">${esc((acc(t.accountId) || {}).name)}</span></td><td>${isUncat(t) ? '<span class="chip" style="background:var(--warn-soft);color:var(--warn)">Uncategorized</span>' : esc((acc(t.categoryId) || {}).name)}</td><td class="num ${t.amount < 0 ? '' : 'pos'}">${money(t.amount)}</td></tr>`).join('') : '<tr><td colspan="5" class="empty">No transactions in this period.</td></tr>'}
      </tbody></table></div></div>`;
  };
  function onboarding() {
    return `<div class="page-head"><div><h1>Welcome to Ledger Desk</h1><p class="sub">Bookkeeping for ${esc(S.company)}, stored ${WHERE}.</p></div><div class="toolbar" style="margin:0"><button class="btn primary scan-cta" data-act="goto" data-v="scan">Scan a bill or receipt</button></div></div>
    <div class="grid two">
      <div class="panel"><h2>Start with your credit card statement</h2>
        <ol class="steps">
          <li>Sign in to your credit card website.</li>
          <li>Find <b>Download transactions</b> and choose <b>QuickBooks Web Connect (.QBO)</b>.</li>
          <li>Bring the file here. Ledger Desk skips anything already imported.</li>
          <li>Bank deposits are never counted as income. Add your income yourself with <b>Record income</b>.</li>
        </ol>
        <div class="toolbar" style="margin-top:16px"><button class="btn primary" data-act="goto" data-v="import">Import a .QBO file</button><button class="btn" data-act="newTxn">Enter a transaction</button></div>
      </div>
      <div class="panel"><h2>Coming from QuickBooks?</h2><p class="muted">Bring over your chart of accounts and every transaction from QuickBooks Desktop or QuickBooks Online.</p>
        <button class="btn primary" data-act="goto" data-v="qb">Restore from QuickBooks</button></div>
      <div class="panel"><h2>Just looking?</h2><p class="muted">Load three months of example credit card activity to see categories, rules and reports in action. You can remove it with one click.</p>
        <button class="btn" data-act="loadSample">Load sample data</button></div>
    </div>`;
  }

  function monthlyChart(n, from, to, pick) {
    let keys = [];
    if (from && to) {
      let d = new Date(+from.slice(0, 4), +from.slice(5, 7) - 1, 1);
      const end = to.slice(0, 7);
      while (monthKey(iso(d)) <= end && keys.length < 36) { keys.push(monthKey(iso(d))); d = new Date(d.getFullYear(), d.getMonth() + 1, 1); }
    } else {
      const d = new Date();
      for (let i = n - 1; i >= 0; i--) keys.push(monthKey(iso(new Date(d.getFullYear(), d.getMonth() - i, 1))));
    }
    const data = keys.map(k => ({ k, inc: 0, exp: 0 }));
    const idx = {}; keys.forEach((k, i) => idx[k] = i);
    accountingRows(pick).forEach(t => {
      const i = idx[monthKey(t.date)];
      if (i == null || (from && t.date < from) || (to && t.date > to)) return;
      if (t.lines) {
        for (const line of t.lines) {
          const account = acc(line.accountId);
          if (account?.type === 'income') data[i].inc -= line.cents / 100;
          if (account?.type === 'expense') data[i].exp += line.cents / 100;
        }
        return;
      }
      const c = acc(t.categoryId); if (!c) return;
      const v = C.categoryAmount(c, t);
      if (c.type === 'income') data[i].inc += v; else if (c.type === 'expense') data[i].exp += v;
    });
    const W = 640, H = 230, L = 64, B = 26, T = 10, Rr = 8;
    const max = Math.max(1, ...data.map(d => Math.max(d.inc, d.exp)));
    const step = niceStep(max / 4), top = Math.ceil(max / step) * step;
    const y = v => T + (H - T - B) * (1 - Math.max(0, v) / top);
    const slot = (W - L - Rr) / data.length, bw = Math.min(26, slot / 3);
    let g = '';
    for (let v = 0; v <= top + 1e-9; v += step) g += `<line x1="${L}" x2="${W - Rr}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" /><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${shortMoney(v)}</text>`;
    data.forEach((d, i) => {
      const cx = L + slot * i + slot / 2;
      g += `<rect x="${cx - bw - 1}" y="${y(d.inc)}" width="${bw}" height="${y(0) - y(d.inc)}" fill="var(--bar-a)" rx="2"><title>${monthLabel(d.k)} income ${money(d.inc)}</title></rect>`;
      g += `<rect x="${cx + 1}" y="${y(d.exp)}" width="${bw}" height="${y(0) - y(d.exp)}" fill="var(--bar-b)" rx="2"><title>${monthLabel(d.k)} expenses ${money(d.exp)}</title></rect>`;
      if (data.length <= 12 || i % Math.ceil(data.length / 12) === 0) g += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${monthLabel(d.k)}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly income and expenses">${g}</svg>`;
  }
  function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw || 1))); const f = raw / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; }
  function shortMoney(v) { return v >= 1000 ? '$' + (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : '$' + Math.round(v); }

  // ======================= REGISTER =======================
  // filed by the program and not moved since ("Done by the AI", aihistory.js)
  // the words printed on a scanned receipt (vendor, number, every line on it), so Search finds them
  const docWords = d => [d.vendor, d.number].concat((d.items || []).map(i => i.d)).filter(Boolean).join(' ');
  const byAI = t => !!t.auto && !t.ignored && !t.matchOf && t.auto.cat === t.categoryId;
  function registerRows() {
    const st = viewState.register;
    if (st.acct !== 'all' && !acc(st.acct)) st.acct = 'all';
    // "Open in Transactions" from the chat (chatlist.js): only those lines, until another filter is picked
    if (st.only && st.only.key !== [st.acct, st.q, st.from, st.to, !!st.uncat].join('|')) st.only = null;
    let list = S.txns.filter(t => {
      if (st.only && !st.only.ids.has(t.id)) return false;
      if (st.acct !== 'all' && t.accountId !== st.acct && t.categoryId !== st.acct) return false;
      if (st.from && t.date < st.from) return false;
      if (st.to && t.date > st.to) return false;
      if (st.uncat && (!isUncat(t) || t.ignored)) return false;
      if (st.ai && !byAI(t)) return false;
      if (st.photo && (st.photo === 'with') !== !!(t.att && t.att.length)) return false;
      if (st.photo === 'without' && (t.amount >= 0 || t.matchOf || t.transferWith || t.source === 'opening')) return false;   // only money spent needs a receipt
      if (!inStore(t, st.store)) return false;
      if (!st.showIgn && t.ignored) return false;
      if (st.q) {
        const q = st.q.toLowerCase();
        const hay = (t.payee + ' ' + (t.memo || '') + ' ' + ((acc(t.categoryId) || {}).name || '') + ' ' + Math.abs(t.amount).toFixed(2) + (t.doc ? ' ' + docWords(t.doc) : '')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    list.sort((a, b) => a.date.localeCompare(b.date) || (a.seq || 0) - (b.seq || 0));
    return list;
  }
  // ---------------- similar transactions, grouped (Uncategorized only) ----------------
  // Same payee once store numbers, check numbers, dates and reference codes are taken out; money in and out kept apart.
  // A bare "CHECK 1234" or "DEPOSIT" says nothing about what it was, so those are never grouped.
  const GENERIC = /^(CHECK|CHK|CHECK PAID|DEPOSIT|MOBILE DEPOSIT|ATM|ATM WITHDRAWAL|WITHDRAWAL|DEBIT|CREDIT|POS|POS PURCHASE|PURCHASE|PAYMENT|TRANSFER|ONLINE TRANSFER|FEE|SERVICE CHARGE|INTEREST|CASH|BRANCH DEPOSIT|ACH|WIRE|MISC|OTHER|UNKNOWN)$/;
  function similarKey(t) {
    if (CP && isUncat(t) && CP.isCardPay(t, acc(t.accountId)) && CP.waiting(t, S)) return 'cardpay:' + t.accountId;   // all payments of one card are one group
    const words = String(t.payee || t.origPayee || '').toUpperCase().replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, ' ').replace(/#\s*\d+/g, ' ')
      .split(/[\s,]+/).map(w => w.replace(/^[^A-Z0-9*&]+|[^A-Z0-9*&]+$/g, '')).filter(w => w && !/^\d+$/.test(w) && !(/\d/.test(w) && w.length >= 7));
    const k = words.slice(0, 6).join(' ');
    if (!k || GENERIC.test(k) || isBankWording(t.payee || t.origPayee)) return 'one:' + t.id;
    return k + '|' + (t.amount < 0 ? 'o' : 'i');
  }
  function similarGroups(list) {
    const map = new Map();
    list.forEach(t => { if (t.ignored) return; const k = similarKey(t); if (!map.has(k)) map.set(k, []); map.get(k).push(t); });
    return Array.from(map.values()).map(ts => ({ ts: ts.sort((a, b) => b.date.localeCompare(a.date)), total: r2(ts.reduce((a, t) => a + t.amount, 0)) }))
      .sort((a, b) => b.ts.length - a.ts.length || Math.abs(b.total) - Math.abs(a.total));
  }
  function groupedTable(list) {
    const asked = window.ledgerCardPayAsked;   // card payments being asked about above the list (cardpayui.js)
    if (asked && asked.size) { list = list.filter(t => !asked.has(t.id)); if (!list.length) return '<div class="empty">Nothing else is waiting here: just the question above.</div>'; }
    const st = viewState.register, sel = st.sel, groups = similarGroups(list), open = st.openGroups || (st.openGroups = new Set());
    const shown = groups.slice(0, st.limit);
    return `<div class="small muted" style="padding:10px 12px;border-bottom:1px solid var(--line)">${list.length} uncategorized in <b>${groups.length} group${groups.length === 1 ? '' : 's'}</b> of similar transactions. Pick a category once and it's used for the whole group.</div>
      <table><thead><tr><th style="width:28px"></th><th>Payee</th><th>How many</th><th>Category for all of them</th>${hasStores() ? '<th>Store</th>' : ''}<th class="num">Total</th><th></th></tr></thead><tbody>
      ${shown.map((g, gi) => {
        const t = g.ts[0], ids = g.ts.map(x => x.id).join(','), k = similarKey(t), isOpen = open.has(k), all = g.ts.every(x => sel.has(x.id));
        const accts = Array.from(new Set(g.ts.map(x => (acc(x.accountId) || {}).name).filter(Boolean)));
        const span = g.ts.length > 1 ? usDate(g.ts[g.ts.length - 1].date) + ' – ' + usDate(t.date) : usDate(t.date);
        return `<tr data-ids="${ids}" data-gk="${esc(k)}" class="grp-row">
          <td><input type="checkbox" class="check" data-act="selGroup"${all ? ' checked' : ''} aria-label="Select this group"></td>
          <td style="min-width:200px"><div class="payee">${esc(t.payee)}</div><div class="memo">${esc(accts.join(', '))} · ${span}</div></td>
          <td>${g.ts.length > 1 ? `<button class="link" data-act="toggleGroup">${g.ts.length} transactions ${isOpen ? '▲' : '▼'}</button>` : '1 transaction'}</td>
          <td><select class="cat uncat" data-change="gcat" aria-label="Category for the group">${catOptions(t.categoryId, t.accountId, g.ts.some(isBankDeposit), g.ts.some(noIncome))}</select></td>
          ${hasStores() ? `<td><select class="store-sel" data-change="gstore" aria-label="Store for the group">${storeOptions(g.ts.every(x => x.store === t.store) && storeById(t.store) ? t.store : '', storeOf(Object.assign({}, t, { store: '' })) ? storeName(storeOf(Object.assign({}, t, { store: '' }))) + ' (account)' : 'No store')}</select></td>` : ''}
          <td class="num ${g.total < 0 ? '' : 'pos'}">${money(g.total)}</td>
          <td style="white-space:nowrap;text-align:right"><button class="btn sm" data-act="groupIgnore" title="Keep them, but leave them out of balances and reports">Ignore ${g.ts.length > 1 ? 'all' : ''}</button></td></tr>` +
          (isOpen ? g.ts.map(x => `<tr data-id="${x.id}" class="grp-item"><td></td><td colspan="2" class="small" style="padding-left:24px">${usDate(x.date)} · ${esc(x.payee)}${x.memo ? ' <span class="muted">' + esc(x.memo.slice(0, 60)) + '</span>' : ''} · <span class="muted">${esc((acc(x.accountId) || {}).name || '')}</span></td><td colspan="${hasStores() ? 2 : 1}"><select class="cat uncat" data-change="cat" aria-label="Category for just this one">${catOptions(x.categoryId, x.accountId, isBankDeposit(x) && !x.transferWith, noIncome(x))}</select></td><td class="num">${money(x.amount)}</td><td></td></tr>`).join('') : '');
      }).join('')}
      </tbody></table>${groups.length > shown.length ? `<div style="padding:12px;text-align:center"><button class="btn" data-act="more">Show ${Math.min(500, groups.length - shown.length)} more groups</button></div>` : ''}`;
  }
  function applyToGroup(ids, catId) {
    const c = acc(catId); let n = 0, skipped = 0;
    ids.forEach(id => { const t = S.txns.find(x => x.id === id); if (!t) return; if (!allowedCat(t, catId)) { skipped++; return; } t.categoryId = catId; delete t.why; if (c && (c.sys === 'uncatIn' || c.sys === 'uncatOut')) t.categoryId = defaultCat(t); n++; });
    return { n, skipped };
  }

  views.register = () => {
    const st = viewState.register;
    const single = st.acct !== 'all' ? acc(st.acct) : null;
    const isCat = !!single && single.type !== 'asset' && single.type !== 'liability'; // a category's transactions (from Chart of Accounts)
    const list = registerRows();
    // running balance (only meaningful for a single account with no other filters)
    const hasJournalPostings = single && journalUses(single.id);
    const showBal = single && !hasJournalPostings && !isCat && !st.q && !st.uncat && !st.from;
    let bal = 0; const balById = {};
    if (showBal) list.forEach(t => { if (t.ignored) return; const amt = t.accountId === single.id ? t.amount : -t.amount; bal += single.type === 'asset' ? amt : -amt; balById[t.id] = r2(bal); });
    const rows = list.slice().reverse();
    const shown = rows.slice(0, st.limit);
    const credit = single && single.type === 'liability';
    const clearing = single && single.sys === 'deposits';
    const outL = clearing ? 'Bank deposit' : credit ? 'Charge' : single && !isCat ? 'Payment' : 'Money out', inL = clearing ? 'Income recorded' : credit ? 'Payment' : single && !isCat ? 'Deposit' : 'Money in';
    const R = ranges();
    let totalOut = 0, totalIn = 0;
    list.forEach(t => { if (t.ignored) return; const amt = single && !isCat && t.categoryId === single.id ? -t.amount : t.amount; if (amt < 0) totalOut -= amt; else totalIn += amt; });
    const catTotal = isCat ? list.filter(t => !t.ignored).reduce((s, t) => s + C.categoryAmount(single, t), 0) : 0;
    const sel = st.sel;
    const nUncat = live().filter(isUncat).length;
    const nIgn = S.txns.filter(t => t.ignored).length;
    const nAI = S.txns.filter(byAI).length;
    return sampleBanner() + `
    <div class="page-head"><div><h1>${single ? esc(single.name) : 'Transactions'}</h1>
      <p class="sub">${isCat ? '<button class="link" data-act="goto" data-v="accounts">← Chart of Accounts</button> · ' : ''}${list.length} transaction${list.length === 1 ? '' : 's'} · ${isCat ? 'total ' + money(catTotal) + ' (for the dates picked)' : 'out ' + money(totalOut) + ' · in ' + money(totalIn)}${single && !isCat ? (hasJournalPostings ? ' · ledger balance ' : ' · balance ') + money(C.natural(single, C.debits(accountingRows())[single.id])) + (credit ? ' owed' : '') : ''}</p></div>
      <div class="toolbar" style="margin:0">${nUncat ? `<button class="btn${st.uncat && st.group !== false ? ' primary' : ''}" data-act="groupPayees" title="Show the uncategorized transactions grouped by payee: pick a category once for the whole group">Group by payee (${nUncat} to sort)</button>` : ''}<button class="btn" data-act="exportRegister">Export CSV</button><button class="btn scan-cta" data-act="goto" data-v="scan">Scan a bill or receipt</button><button class="btn" data-act="autoAll" title="Categorize uncategorized transactions and match transfers">Auto-categorize</button><button class="btn" data-act="newIncome">Record income</button><button class="btn primary" data-act="newTxn">Add transaction</button></div></div>
    ${clearing ? `<div class="notice">Bank deposits land here instead of in income. Record your income with <b>Record income</b> and choose "Already in a bank deposit". This balance is deposits you haven't recorded as income or sorted yet.</div>` : ''}
    ${hasJournalPostings ? `<div class="notice">Journal entries for this account appear in the <button class="link" data-act="journalLedger" data-acct="${esc(single.id)}">General Ledger</button>.</div>` : ''}
    <div class="toolbar">
      <select id="fAcct" data-change="fAcct" aria-label="Account">${isCat ? `<option value="${single.id}" selected>Category: ${esc(single.name)}</option>` : ''}${registerOptions(st.acct, true)}</select>
      <select id="fRange" data-change="fRange" aria-label="Date range">${Object.entries(R).map(([k, v]) => `<option value="${k}"${st.range === k ? ' selected' : ''}>${v[0]}</option>`).join('')}<option value="custom"${st.range === 'custom' ? ' selected' : ''}>Custom…</option></select>
      ${st.range === 'custom' ? `<input type="date" id="fFrom" data-change="fFrom" value="${st.from}" aria-label="From"><input type="date" id="fTo" data-change="fTo" value="${st.to}" aria-label="To">` : ''}
      ${hasStores() ? `<select id="fStore" data-change="fStore" aria-label="Store"><option value="all"${st.store === 'all' ? ' selected' : ''}>All stores</option>${stores().map(x => `<option value="${x.id}"${st.store === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}<option value=""${st.store === '' ? ' selected' : ''}>No store</option></select>` : ''}
      <input type="search" class="grow" id="fQ" data-input="fQ" placeholder="Search payee, memo, category, amount or receipt" value="${esc(st.q)}">
      <label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" class="check" id="fUncat" data-change="fUncat"${st.uncat ? ' checked' : ''}> Uncategorized only (${nUncat})</label>
      ${nAI || st.ai ? `<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" class="check" id="fAI" data-change="fAI"${st.ai ? ' checked' : ''}> Done by the AI (${nAI})</label>${st.ai && window.LedgerAIHistoryRules ? '<button type="button" class="link" data-act="ahOpen">See them by payee</button>' : ''}` : ''}
      ${st.uncat ? `<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" class="check" id="fGroup" data-change="fGroup"${st.group !== false ? ' checked' : ''}> Group similar</label>` : ''}
      <select id="fPhoto" data-change="fPhoto" aria-label="Receipt"><option value="">Receipt or not</option><option value="with"${st.photo === 'with' ? ' selected' : ''}>With receipt</option><option value="without"${st.photo === 'without' ? ' selected' : ''}>No receipt</option></select>
      ${nIgn ? `<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" class="check" id="fIgn" data-change="fIgn"${st.showIgn ? ' checked' : ''}> Show ignored (${nIgn})</label>` : ''}
    </div>
    ${sel.size ? `<div class="sel-bar"><b>${sel.size} selected</b><span>Categorize as</span><select id="bulkCat" aria-label="Category">${catOptions('')}</select><button class="btn sm primary" data-act="bulkCat">Apply</button>${hasStores() ? `<span>Store</span><select id="bulkStore" aria-label="Store">${storeOptions('', "Account's store")}</select><button class="btn sm" data-act="bulkStore">Set store</button>` : ''}<button class="btn sm" data-act="bulkIgnore">Ignore</button>${st.showIgn ? '<button class="btn sm" data-act="bulkRestore">Restore</button>' : ''}<button class="btn sm danger" data-act="bulkDel">Delete</button><button class="link" data-act="clearSel">Clear selection</button></div>` : ''}
    <div class="panel" style="padding:0"><div class="table-wrap">
    ${st.uncat && st.group !== false && list.length ? groupedTable(list) : list.length ? `<table><thead><tr><th style="width:28px"><input type="checkbox" class="check" data-act="selAll" aria-label="Select all"${shown.length && shown.every(t => sel.has(t.id)) ? ' checked' : ''}></th><th>Date</th><th>Payee</th>${single && !isCat ? '' : '<th>Account</th>'}<th>Category</th>${hasStores() ? '<th>Store</th>' : ''}<th class="num">${outL}</th><th class="num">${inL}</th>${showBal ? '<th class="num">Balance</th>' : ''}<th></th></tr></thead><tbody>
    ${shown.map(t => {
      const viaCat = single && !isCat && t.categoryId === single.id;
      const amt = viaCat ? -t.amount : t.amount;
      const other = viaCat ? t.accountId : t.categoryId;
      const unc = isUncat(t);
      return `<tr data-id="${t.id}"${t.ignored ? ' class="ignored"' : ''}>
        <td><input type="checkbox" class="check" data-act="sel"${sel.has(t.id) ? ' checked' : ''} aria-label="Select"></td>
        <td class="num small" style="text-align:left;white-space:nowrap">${usDate(t.date)}${lineMark(t)}</td>
        <td style="min-width:180px"><button class="link payee" style="color:inherit;text-decoration:none" data-act="edit">${esc(t.payee)}</button>${window.LedgerReceipts ? window.LedgerReceipts.mark(t, st.q) : ''}${t.memo ? `<div class="memo">${esc(t.memo)}</div>` : ''}</td>
        ${single && !isCat ? '' : `<td><span class="chip ${(acc(t.accountId) || {}).detail === 'credit' ? 'cc' : ''}">${esc((acc(t.accountId) || {}).name || '?')}</span></td>`}
        <td>${t.matchOf ? '<span class="chip">Matched transfer · duplicate hidden</span>' : t.ignored ? '<span class="chip">Ignored · not counted</span>' : viaCat ? `<span class="small">${esc((acc(other) || {}).name)}</span>${t.transferWith ? '<div class="why">↔ Transfer, matched · <button class="link" data-act="unmatchOne">Unmatch</button></div>' : ''}` : (t.source === 'income' || qbIncomeDeposit(t)) ? `<span class="small">${esc((acc(t.categoryId) || {}).name)}</span>` : `<select class="cat${unc ? ' uncat' : ''}" data-change="cat" aria-label="Category">${catOptions(t.categoryId, t.accountId, isBankDeposit(t) && !t.transferWith, noIncome(t))}</select>`}${!t.ignored && t.transferWith ? '<div class="why">↔ Transfer, matched · <button class="link" data-act="unmatchOne">Unmatch</button></div>' : !t.ignored && t.why && !unc ? '<div class="why" title="' + esc(t.why) + '">' + (byAI(t) && (t.auto.ok || t.auto.run !== 'import') ? 'AI · ' + (t.auto.ok ? 'checked by you' : esc(t.why)) : 'Auto · ' + esc(t.why)) + '</div>' : ''}${!t.ignored && t.auto && t.auto.big && t.auto.cat === t.categoryId ? '<div class="why">' + esc(window.LedgerDoBooksRules.BIG_NOTE) + '</div>' : ''}</td>
        ${hasStores() ? `<td>${t.ignored ? '' : `<select class="store-sel" data-change="store" aria-label="Store">${storeOptions(t.store && storeById(t.store) ? t.store : '', storeOf(Object.assign({}, t, { store: '' })) ? storeName(storeOf(Object.assign({}, t, { store: '' }))) + ' (account)' : 'No store')}</select>`}</td>` : ''}
        <td class="num">${amt < 0 ? money(-amt) : ''}</td>
        <td class="num pos">${amt >= 0 ? money(amt) : ''}</td>
        ${showBal ? `<td class="num">${t.ignored ? '' : money(balById[t.id])}</td>` : ''}
        <td style="white-space:nowrap;text-align:right">${t.matchOf ? '<button class="btn sm" data-act="unmatchOne">Unmatch</button>' : t.ignored ? '<button class="btn sm" data-act="restoreOne">Restore</button>' : (viaCat || t.source === 'income' ? '' : '<button class="btn sm" data-act="mkRule" title="Create a rule from this payee">Rule</button> ') + '<button class="btn sm" data-act="ignoreOne" title="Keep it, but leave it out of balances and reports">Ignore</button>'} <button class="btn sm danger" data-act="delOne" title="Delete this transaction">Delete</button></td>
      </tr>`;
    }).join('')}
    </tbody></table>${rows.length > shown.length ? `<div style="padding:12px;text-align:center"><button class="btn" data-act="more">Show ${Math.min(500, rows.length - shown.length)} more of ${rows.length - shown.length}</button></div>` : ''}`
      : `<div class="empty">${S.txns.length ? 'No transactions match these filters.' : 'No transactions yet.'}<div class="toolbar" style="justify-content:center;margin-top:12px"><button class="btn primary" data-act="goto" data-v="import">Import a .QBO file</button></div></div>`}
    </div></div>`;
  };

  // small marks next to the date: reconciled with a statement, locked month
  const lineMark = t => (t.rec ? ' <span class="ln-mark ok" title="Reconciled with a statement">✓</span>' : '') + (!t.ignored && lockedOn(t.date) ? ' <span class="ln-mark" title="In a locked month">🔒</span>' : '');
  // "Filed by the AI on 12/23/2026: the reason" (no date when the books did not keep it)
  function filedSays(t) {
    const H = window.LedgerAIHistoryRules, at = H ? H.filedAt(t, (S.auto || {}).last) : 0, why = t.auto.why || t.why || '';
    return 'Filed by the AI' + (at ? ' on ' + usDate(H.dayOf(at)) : '') + (why ? ': ' + why : '') + (t.auto.ok ? ' · checked by you' : '');
  }
  function txnModal(t) {
    const isNew = !t;
    const regs = registers();
    if (!regs.length) { toast('Add a bank or credit card account first (Chart of Accounts).'); return; }
    if (t && t.source === 'income') { incomeModal(t); return; }
    t = t || { id: '', date: today(), payee: '', memo: '', amount: 0, accountId: viewState.register.acct !== 'all' ? viewState.register.acct : (regs.find(a => a.detail === 'credit') || regs[0]).id, categoryId: '' };
    const out = t.amount < 0 ? (-t.amount).toFixed(2) : '', inn = t.amount > 0 ? t.amount.toFixed(2) : '';
    const qbInc = !isNew && qbIncomeDeposit(t);
    modal(`<h2>${isNew ? 'Add transaction' : 'Edit transaction'}</h2>
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:12px">
        <label class="field">Date<input type="date" id="mDate" value="${t.date}"></label>
        <label class="field">Account<select id="mAcct">${registerOptions(t.accountId)}</select></label>
        <label class="field" style="grid-column:1/-1">Payee<input type="text" id="mPayee" value="${esc(t.payee)}" placeholder="Who was paid, or who paid you"></label>
        <label class="field" style="grid-column:1/-1">Category<select id="mCat">${catOptions(t.categoryId || sysAcc('uncatOut').id, t.accountId, isBankDeposit(t) && !qbInc)}</select><span class="small muted">Money coming into a bank account is never income here. To record income, use Record income.</span></label>
        <label class="field">Money out (charge / payment)<input type="number" step="0.01" min="0" id="mOut" value="${out}" placeholder="0.00"></label>
        <label class="field">Money in (deposit / card payment)<input type="number" step="0.01" min="0" id="mIn" value="${inn}" placeholder="0.00"></label>
        <label class="field" style="grid-column:1/-1">Memo<input type="text" id="mMemo" value="${esc(t.memo)}"></label>
        ${hasStores() ? `<label class="field" style="grid-column:1/-1">Store<select id="mStore">${storeOptions(t.store && storeById(t.store) ? t.store : '', "The account's store" + (storeById((acc(t.accountId) || {}).store) ? ' (' + storeName(acc(t.accountId).store) + ')' : ''))}</select></label>` : ''}
      </div>
      ${window.LedgerReceipts && !isNew ? window.LedgerReceipts.inEdit(t) : t.att && t.att.length && window.ledgerPhotos ? '<p><button type="button" class="btn" id="mPhoto">📎 See the photo</button></p>' : ''}
      ${!isNew && byAI(t) ? `<p class="small muted" id="mByAI">${esc(filedSays(t))}</p>` : ''}
      <p class="small muted" id="mErr"></p>
      <div class="actions">${isNew ? '' : '<button class="btn danger" id="mDel">Delete</button><button class="btn" id="mIgn" style="margin-right:auto">' + (t.ignored ? 'Restore' : 'Ignore') + '</button>'}<button class="btn" id="mCancel">Cancel</button><button class="btn primary" id="mSave">Save</button></div>`, card => {
      card.querySelector('#mCancel').onclick = closeModal;
      if (window.LedgerReceipts && !isNew) window.LedgerReceipts.wireEdit(card, t);
      const photo = card.querySelector('#mPhoto'); if (photo) photo.onclick = () => window.ledgerPhotos.view(t.att);
      if (!isNew) {
        card.querySelector('#mDel').onclick = () => { closeModal(); deleteTxns([t.id]); };
        card.querySelector('#mIgn').onclick = () => { closeModal(); ignoreTxns([t.id], !t.ignored); };
      }
      // Keep the category list right when the amount or account changes (deposits can't be income)
      const refreshCats = () => {
        const o = parseFloat(card.querySelector('#mOut').value) || 0, i = parseFloat(card.querySelector('#mIn').value) || 0;
        const probe = { accountId: card.querySelector('#mAcct').value, amount: i - o };
        const sel = card.querySelector('#mCat'), cur = sel.value;
        sel.innerHTML = catOptions(allowedCat(probe, cur) || acc(cur).sys ? cur : defaultCat(probe), probe.accountId, isBankDeposit(probe));
        if (!acc(sel.value) || !allowedCat(probe, sel.value)) sel.value = defaultCat(probe);
      };
      if (!qbInc) ['#mOut', '#mIn', '#mAcct'].forEach(q => card.querySelector(q).addEventListener('change', refreshCats));
      card.querySelector('#mSave').onclick = () => {
        const o = parseFloat(card.querySelector('#mOut').value) || 0, i = parseFloat(card.querySelector('#mIn').value) || 0;
        const amt = r2(i - o);
        const accountId = card.querySelector('#mAcct').value, categoryId = card.querySelector('#mCat').value;
        const err = card.querySelector('#mErr');
        if (!card.querySelector('#mDate').value) { err.textContent = 'Enter a date.'; return; }
        if (!amt) { err.textContent = 'Enter an amount in Money out or Money in.'; return; }
        if (accountId === categoryId) { err.textContent = 'The category must be different from the account.'; return; }
        if (!allowedCat({ accountId, amount: amt }, categoryId) && !(qbInc && categoryId === t.categoryId)) { err.textContent = 'A deposit into a bank account can\'t be income. Pick another category, or use Record income.'; return; }
        const x = isNew ? { id: uid(), seq: Date.now(), source: 'manual' } : S.txns.find(z => z.id === t.id);
        const was = x.categoryId;
        delete x.why;
        Object.assign(x, { date: card.querySelector('#mDate').value, payee: card.querySelector('#mPayee').value.trim() || '(no payee)', memo: card.querySelector('#mMemo').value.trim(), amount: amt, accountId, categoryId });
        const ms = card.querySelector('#mStore'); if (ms) { if (ms.value) x.store = ms.value; else delete x.store; }
        const c = acc(categoryId); if (c && (c.sys === 'uncatIn' || c.sys === 'uncatOut')) x.categoryId = defaultCat(x);
        if (isNew) S.txns.push(x);
        save(); closeModal(); render(); toast(isNew ? 'Transaction added' : 'Transaction saved');
        if (x.categoryId !== was && learnt([x.id])) render();
      };
    });
  }

  function ruleModal(prefill) {
    prefill = prefill || {};
    modal(`<h2>${prefill.id ? 'Edit rule' : 'New bank rule'}</h2>
      <p class="muted small" style="margin-top:0">When an imported transaction's payee or memo contains the text below, Ledger Desk assigns the category automatically.</p>
      <div class="grid" style="gap:12px">
        <label class="field">Payee contains<input type="text" id="rMatch" value="${esc(prefill.match || '')}" placeholder="e.g. AMAZON"></label>
        <label class="field">Applies to<select id="rSign"><option value="any">Money in or out</option><option value="out"${prefill.sign === 'out' ? ' selected' : ''}>Money out only (charges)</option><option value="in"${prefill.sign === 'in' ? ' selected' : ''}>Money in only (payments, refunds)</option></select></label>
        <label class="field">Set category to<select id="rCat">${catOptions(prefill.categoryId || '')}</select><span class="small muted">Rules never turn a bank deposit into income.</span></label>
        <label class="field">Rename payee to (optional)<input type="text" id="rRename" value="${esc(prefill.rename || '')}" placeholder="e.g. Amazon"></label>
        ${hasStores() ? `<label class="field">Set store to (optional)<select id="rStore">${storeOptions(prefill.store || '', "Don't change (the account's store)")}</select></label>` : ''}
        <label class="small" style="display:flex;gap:8px;align-items:center"><input type="checkbox" class="check" id="rApply" checked> Also apply to existing uncategorized transactions</label>
      </div><p class="small muted" id="rErr"></p>
      <div class="actions"><button class="btn" id="rCancel">Cancel</button><button class="btn primary" id="rSave">Save rule</button></div>`, card => {
      card.querySelector('#rCancel').onclick = closeModal;
      card.querySelector('#rSave').onclick = () => {
        const match = card.querySelector('#rMatch').value.trim();
        if (!match) { card.querySelector('#rErr').textContent = 'Enter the text to look for.'; return; }
        if (!acc(card.querySelector('#rCat').value)) { card.querySelector('#rErr').textContent = 'Pick a category.'; return; }
        const r = prefill.id ? S.rules.find(x => x.id === prefill.id) : { id: uid() };
        Object.assign(r, { match, sign: card.querySelector('#rSign').value, categoryId: card.querySelector('#rCat').value, rename: card.querySelector('#rRename').value.trim() });
        const rs = card.querySelector('#rStore'); if (rs) { if (rs.value) r.store = rs.value; else delete r.store; }
        if (!prefill.id) S.rules.push(r);
        let n = 0;
        if (card.querySelector('#rApply').checked) n = applyRulesToUncat();
        save(); closeModal(); render(); toast('Rule saved' + (n ? ' · ' + n + ' transaction' + (n === 1 ? '' : 's') + ' categorized' : ''));
      };
    });
  }
  function applyRulesToUncat() {
    let n = 0;
    S.txns.forEach(t => {
      if (t.ignored || lockedOn(t.date) || !(isUncat(t) || t.categoryId === depAcc().id)) return;
      const r = C.matchRule(S.rules, t);
      if (r && allowedCat(t, r.categoryId) && r.categoryId !== t.categoryId) { t.categoryId = r.categoryId; if (r.rename) t.payee = r.rename; if (storeById(r.store)) t.store = r.store; n++; }
    });
    return n;
  }
  function suggestMatch(payee) {
    const words = payee.replace(/[#*]/g, ' ').split(/\s+/).filter(w => w && !/\d{3,}/.test(w));
    return words.slice(0, 2).join(' ') || payee;
  }

  // ======================= IMPORT =======================
  views.import = () => {
    const p = viewState.import.pending;
    return sampleBanner() + `<div class="page-head"><div><h1>Import statements</h1><p class="sub">${CO ? 'Importing into <b>' + esc(S.company) + '</b>. ' : ''}QuickBooks Web Connect (.qbo), Quicken (.qfx) and Money (.ofx) statement files, a <b>CSV</b> download, or the <b>PDF statement</b> from your bank or card (a scanned PDF is read by your AI PC). A CSV is read in this browser.</p></div></div>
    ${scanPanel()}${p ? importReview(p) : `
    <div class="drop" id="drop"><strong>${matchMedia('(pointer: coarse)').matches ? 'Choose your .QBO, .CSV or PDF statement' : 'Drop your .QBO, .CSV or PDF statement here'}</strong><span class="muted">or</span>
      <div style="margin-top:10px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><label class="btn primary" for="fileIn" style="display:inline-block">📄 Choose .QBO file…</label><input type="file" id="fileIn" accept=".qbo,.qfx,.ofx,.QBO,.QFX,.OFX" multiple hidden><label class="btn primary" for="pdfIn" style="display:inline-block">📑 Upload PDF statement…</label><input type="file" id="pdfIn" accept="application/pdf,.pdf,.PDF" multiple hidden><label class="btn primary" for="csvIn" style="display:inline-block">📊 Choose .CSV file…</label><input type="file" id="csvIn" accept=".csv,text/csv,.txt" multiple hidden></div>
      ${viewState.import.busy ? `<p class="small" style="margin-top:12px"><span class="spin"></span>${esc(viewState.import.busy)}</p>` : ''}
      <p class="small muted" style="margin-top:12px">Duplicates are skipped automatically, so it is safe to import overlapping date ranges.</p></div>
    <div class="panel" style="margin-top:16px"><h2>Where to get the file</h2>
      <ol class="steps"><li>Log in to your credit card or bank website.</li><li>Open the account, then look for <b>Download</b>, <b>Export</b> or the download icon above the transaction list.</li><li>Pick a date range and the format <b>QuickBooks Web Connect</b> or <b>QuickBooks (.QBO)</b>. Quicken (.QFX) works too.</li><li>No .QBO download? Use the monthly <b>PDF statement</b> instead. Ledger Desk reads the transactions from it in this browser and checks them against the statement's own beginning and ending balance. It must be the PDF from the bank, not a scan or photo.</li><li>No .QBO download? A CSV (sometimes called Excel or spreadsheet) works too. It is read in this browser. A CSV does not say which account it belongs to, so you pick the account before importing.</li></ol></div>`}`;
  };
  afterRender.import = () => {
    const drop = $('#drop'), inp = $('#fileIn');
    if (inp) inp.addEventListener('change', () => readFiles(inp.files));
    const pin = $('#pdfIn'); if (pin) pin.addEventListener('change', () => readFiles(pin.files));
    const cin = $('#csvIn'); if (cin) cin.addEventListener('change', () => readFiles(cin.files));
    if (drop) {
      ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
      ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
      drop.addEventListener('drop', e => readFiles(e.dataTransfer.files));
    }
  };
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => { if (!e.target.closest('#drop')) { e.preventDefault(); if (e.dataTransfer.files.length) { go('import'); readFiles(e.dataTransfer.files); } } });

  async function readFiles(files) {
    const stmts = [], errors = [];
    for (const f of Array.from(files)) {
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        viewState.import.busy = 'Reading ' + f.name + '…'; if (view === 'import') render();
        try { [].concat(await pdfToStmt(f)).forEach(x => stmts.push(x)); }
        catch (e) {
          if (e.scanWait) { const w = viewState.import.waiting; if (!w.some(x => x.file === f)) w.push({ id: uid(), file: f, msg: e.message }); else w.find(x => x.file === f).msg = e.message; scanWatch(); }
          else if (e.cancelled) toast('Cancelled. Nothing was imported from ' + f.name + '.');
          else errors.push(f.name + ': ' + e.message);
        }
        viewState.import.busy = '';
        continue;
      }
      try {
        const text = await f.text();
        if (!/\.(qbo|qfx|ofx)$/i.test(f.name) && window.LedgerCsv && window.LedgerCsv.looksLikeCsv(f.name, f.type, text) && !/<OFX>|OFXHEADER/i.test(text.slice(0, 2000))) csvToStmts(f, text).forEach(x => stmts.push(x));
        else C.parseOFX(text).forEach(s => { s.fileName = f.name; stmts.push(s); });
      } catch (e) { errors.push(f.name + ': ' + e.message); }
    }
    if (errors.length) toast(errors.join(' · '));
    if (!stmts.length) { if (view === 'import') render(); return; }
    if (view !== 'import' && stmts.some(x => x.scan)) toast('A scanned statement is ready to review on the Import page.', 'Open', () => go('import'));
    stmts.forEach((s, i) => {
      s.key = 'st' + i;
      (s.txns || []).forEach(nameFromMemo);   // the review already shows who was paid
      if (s.loan) { loanInit(s); return; }
      if (s.source === 'csv') { csvPickTarget(s); return; }
      const last4 = (s.acctId || '').replace(/\D/g, '').slice(-4);
      const existing = S.accounts.find(a => a.ofxId && a.ofxId === s.acctId) || (s.source === 'pdf' && s.last4 ? S.accounts.find(a => !a.archived && a.detail === (s.kind === 'credit' ? 'credit' : 'bank') && (String(a.ofxId || '').replace(/\D/g, '').endsWith(s.last4) || a.name.includes(s.last4))) : null);
      s.target = existing ? existing.id : 'new';
      if (s.source === 'pdf') { s.setOpening = !existing && s.ledgerBalance != null; s.otherCo = null; return; }
      s.newName = (s.kind === 'credit' ? 'Credit Card' : (s.acctType === 'SAVINGS' ? 'Savings' : 'Checking')) + (last4 ? ' •' + last4 : '');
      if (s.org && s.org.length > 2) s.newName = s.org.replace(/\b\w/g, c => c.toUpperCase()).slice(0, 24) + ' ' + s.newName;
      s.setOpening = !existing && s.ledgerBalance != null;
      s.otherCo = existing ? null : otherCompanyFor(s.acctId);
    });
    viewState.import.pending = stmts;
    render();
  }

  // ---- CSV statements (csvstmt.js does the reading; nothing is imported until the owner picks the account and clicks Import) ----
  function csvToStmts(f, text) {
    const CV = window.LedgerCsv; if (!CV) throw new Error('the CSV reader did not load. Refresh the page and try again.');
    const o = CV.open(text), many = o.parts.length > 1;
    if (o.loan) return [{ source: 'csv', loan: o.loan, kind: 'bank', acctId: '', last4: '', org: '', txns: [], fileName: f.name, target: '', newName: '', setOpening: false, otherCo: null }];
    return o.parts.map(part => {
      const s = { source: 'csv', kind: 'bank', acctId: '', last4: '', org: '', txns: [], fileName: f.name + (many ? ' · account ' + (part.value.replace(/\D/g, '').slice(-4) ? 'ending ' + part.value.replace(/\D/g, '').slice(-4) : part.value) : ''), target: '', newName: '', setOpening: false, otherCo: null,
        csv: { rows: part.rows, header: o.header, map: Object.assign({}, o.map), swap: false, newKind: 'bank', open: !o.map.sure, built: null, err: '', nameEdited: false } };
      csvRebuild(s); return s;
    });
  }
  // which way to read the file depends on the account kind, so this runs again whenever the account or kind changes
  function csvKindOf(s) { if (!s.target) return ''; if (s.target === 'new') return s.csv.newKind; const a = acc(s.target); return a && a.detail === 'credit' ? 'credit' : 'bank'; }
  function csvRebuild(s) {
    const c = s.csv, kind = csvKindOf(s);
    try { c.built = window.LedgerCsv.build(c.rows, c.header, c.map, { kind, swap: c.swap }); c.err = ''; }
    catch (e) { c.built = null; c.err = e.message === window.LedgerCsv.NO_STMT ? 'Pick which column is the Amount, or which are Money out and Money in.' : e.message; }
    const b = c.built;
    s.txns = b ? b.txns : []; s.txns.forEach(nameFromMemo); s.last4 = b ? b.last4 : ''; s.kind = kind === 'credit' ? 'credit' : 'bank';
    s.ledgerBalance = b && b.check.state === 'pass' && b.check.follows ? b.check.end : null;   // not after a swap, or with too few rows to tell: the balance would not match the rows
    s.ledgerDate = s.txns.length ? s.txns[s.txns.length - 1].date : '';
    if (!c.nameEdited) s.newName = (s.kind === 'credit' ? 'Credit Card' : 'Checking') + (s.last4 ? ' •' + s.last4 : '');
    if (s.target === 'new') s.setOpening = s.ledgerBalance != null;
  }
  // an account is picked for the owner ONLY when the file itself names it and exactly one open bank or card account ends with it
  function csvPickTarget(s) {
    s.target = '';
    if (s.last4) {
      const m = S.accounts.filter(a => !a.archived && (a.detail === 'bank' || a.detail === 'credit') && (String(a.ofxId || '').replace(/\D/g, '').endsWith(s.last4) || a.name.includes(s.last4)));
      if (m.length === 1) { s.target = m[0].id; s.csvAuto = true; csvRebuild(s); }
    }
  }
  const endsWith4 = (a, last4) => String(a.ofxId || '').replace(/\D/g, '').endsWith(last4) || a.name.includes(last4);
  // the file names an account that this company does not have, but another of the owner's companies does (by its last 4 digits)
  function csvOtherCompany(s) {
    if (!CO || !s.last4 || S.accounts.some(a => !a.archived && endsWith4(a, s.last4))) return null;
    const hit = CO.list().list.find(c => c.file !== CUR && (c.ofxIds || []).some(id => String(id).replace(/\D/g, '').endsWith(s.last4)));
    return hit ? hit.name : null;
  }
  // ---- a loan's payment list: entered with one click by the plan in csvstmt.js (loanPlan). Nothing in the books changes until the owner clicks Enter. ----
  const loanAccounts = () => sortAccs(S.accounts.filter(a => a.type === 'liability' && !a.archived && a.detail !== 'credit' && a.sys !== 'deposits'));
  const expenseAccounts = () => sortAccs(S.accounts.filter(a => a.type === 'expense' && !a.archived && !a.sys));   // not "Uncategorized Expense"
  // the books as plain data for the planner (journals count for the loan's balance; only bank lines are matched)
  function loanBooks(loanId) {
    const bankIds = S.accounts.filter(a => a.type === 'asset' && !a.archived).map(a => a.id), rows = live();
    const dates = pred => rows.filter(pred).map(t => t.date).sort()[0] || '';
    const la = loanId && acc(loanId);
    return { txns: S.txns, bankIds, registerIds: registers(true).map(a => a.id), uncatIds: S.accounts.filter(a => a.sys === 'uncatIn' || a.sys === 'uncatOut').map(a => a.id), loanId, catName: id => (acc(id) || { name: 'another account' }).name,
      balanceAt: d => (la ? C.natural(la, C.debits(accountingRows(), { to: d })[loanId]) : 0),
      booksStart: dates(t => bankIds.includes(t.accountId)), openingDate: dates(t => t.source === 'opening'), loanStart: loanId ? dates(t => t.accountId === loanId || t.categoryId === loanId) : '' };
  }
  const loanPlanFor = (s, loanId) => window.LedgerCsv.loanPlan(s.loan, loanBooks(loanId === undefined ? (s.loanUi.target === 'new' ? '' : s.loanUi.target) : loanId));
  function loanInit(s) {
    const ic = expenseAccounts(), pick = ic.find(a => a.name.toLowerCase() === 'interest paid') || ic.find(a => /interest/i.test(a.name));
    s.loanUi = { target: '', newName: 'Loan', intCat: pick ? pick.id : '', openOn: true, done: null, auto: '' };
    // pick a loan account for the owner ONLY on proof: exactly one loan account where the bank's own balance agrees with the books
    // (an account with nothing in it proves nothing: its starting balance would come from this very file)
    const hits = loanAccounts().filter(a => { const p = loanPlanFor(s, a.id); return p.check && p.check.match && !p.opening; });
    if (hits.length === 1) { s.loanUi.target = hits[0].id; s.loanUi.auto = hits[0].name; }
  }
  const loanFeeCat = s => { const f = expenseAccounts().find(a => a.name.toLowerCase() === 'bank & card fees'); return f ? f.id : s.loanUi.intCat; };
  // why the Enter button cannot be used yet ('' = it can)
  function loanBlock(s, plan) {
    const U = s.loanUi;
    if (!U.target) return 'Choose the loan account first';
    if (U.target === 'new') { const n = U.newName.trim(); if (!n) return 'Give the new loan account a name'; if (S.accounts.some(a => a.name.toLowerCase() === n.toLowerCase())) return 'That account name is already used'; }
    if (!plan.todo) return 'Nothing new to enter';
    if (!U.intCat && plan.rows.some(r => r.state === 'enter' && (r.intPart === 'add' || r.latePart === 'add'))) return 'Choose where the interest goes';
    return '';
  }
  const loanCheckText = (c, past) => c.match ? `${past ? '✓ ' : ''}${past ? 'The loan shows' : 'After this the loan will show'} <b>${money(c.book)}</b> owed after the ${usDate(c.at)} payment, the same as the bank's list.`
    : `${past ? 'The loan shows' : 'After this the books would show'} <b>${money(c.book)}</b> owed after the ${usDate(c.at)} payment, but the bank's list shows <b>${money(c.bank)}</b> (difference ${money(Math.abs(r2(c.book - c.bank)))}).${past ? ' Check the starting balance and the earlier payments.' : ' The starting balance or earlier payments may be missing. You can still enter these payments.'}`;
  function loanCard(s) {
    const L = s.loan, U = s.loanUi, plan = loanPlanFor(s), c = plan.counts, red = 'border-color:var(--neg,#b42318);color:var(--neg,#b42318)', green = 'border-color:var(--pos,#067647);color:var(--pos,#067647)';
    const block = U.done ? '' : loanBlock(s, plan), chosen = !!U.target, ex = U.target === 'new' || !U.target ? null : acc(U.target);
    const bankText = r => !r.bank ? 'not found' : `${esc((acc(r.bank.accountId) || { name: '' }).name)} · ${usDate(r.bank.date)}${(() => { const t = S.txns.find(x => x.id === r.bank.id); const w = !t ? '' : t.memo && t.memo.length > (t.payee || '').length ? t.memo : (t.payee || t.memo || ''); return w ? ' · ' + esc(w.length > 44 ? w.slice(0, 44) + '…' : w) : ''; })()}${r.bank.was === 'other' ? `<div class="small" style="color:var(--neg,#b42318)">now under ${esc(r.bank.catName)}</div>` : ''}`;
    const doText = r => r.state === 'enter' ? 'Will be entered: ' + r.does.join(', ') : r.state === 'done' ? (r.payMissing ? 'Interest is entered; the payment is not in your bank account yet' : 'Already entered')
      : r.state === 'missing' ? 'Not in your bank account yet: left out' : r.state === 'before' ? (r.beforeWhy === 'loan' ? 'Before this loan account starts: left out' : 'Before your books start: left out') : 'Left out: ' + (r.escrow !== 0 ? 'escrow' : 'a reversed payment') + ' is not built yet';
    const countLine = `${L.count} payment${L.count === 1 ? '' : 's'}: ${c.enter} will be entered · ${c.done} already entered · ${c.missing} not in your bank account yet` + (c.before ? ` · ${c.before} before your books start` : '') + (c.unsupported ? ` · ${c.unsupported} left out` : '');
    const label = U.done ? '' : block || 'Enter ' + plan.todo + ' payment' + (plan.todo === 1 ? '' : 's');
    return `<div class="stmt" data-key="${s.key}">
      <div class="stmt-head"><div><h2 style="margin:0">Loan payment list (not a statement)</h2>
        <div class="muted small">${esc(s.fileName)} · ${usDate(L.from)} – ${usDate(L.to)}</div></div>
        <div class="num"><div>${L.count} payment${L.count === 1 ? '' : 's'}</div><div class="small muted">${money(L.paid)} paid · interest ${money(L.interest)}</div></div></div>
      ${U.done ? `<div class="notice" style="${U.done.check && !U.done.check.match ? red : green}" data-loan="done"><b>${U.done.n} payment${U.done.n === 1 ? '' : 's'} entered.</b> ${U.done.check ? loanCheckText(U.done.check, true).replace(/^✓ /, U.done.check.match ? '✓ ' : '') : ''}</div>` : ''}
      ${U.done ? '' : `<div class="notice">This file lists a loan's payments. It is not imported like a statement. Each payment in your bank account is pointed at the loan, and one line is added for that payment's interest, so the loan goes down only by the part that paid it down. Nothing changes until you click the button below.</div>`}
      <div class="form-row" style="margin-top:12px">
        <label class="field">Loan account<select data-change="loanTarget"${U.done ? ' disabled' : ''}><option value=""${!U.target ? ' selected' : ''}>Choose the loan account…</option>${loanAccounts().map(a => `<option value="${a.id}"${U.target === a.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}<option value="new"${U.target === 'new' ? ' selected' : ''}>New loan account…</option></select></label>
        ${U.target === 'new' ? `<label class="field" style="flex:1;min-width:200px">New loan account name<input type="text" data-input="loanName" value="${esc(U.newName)}"${U.done ? ' disabled' : ''}></label>` : ''}
        <label class="field">Interest goes to<select data-change="loanIntCat"${U.done ? ' disabled' : ''}><option value=""${!U.intCat ? ' selected' : ''}>Choose…</option>${expenseAccounts().map(a => `<option value="${a.id}"${U.intCat === a.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      </div>
      ${U.auto && ex && ex.name === U.auto ? `<div class="notice">The file's balance agrees with <b>${esc(U.auto)}</b>, so it was picked. Check that it is the right loan.</div>` : ''}
      ${chosen && plan.opening && !U.done ? `<label class="small" style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" class="check" data-change="loanOpen"${U.openOn ? ' checked' : ''}> Start the loan at ${money(plan.opening.amount)} owed on ${usDate(plan.opening.date)} (what was owed before the first payment entered)${ex ? '. ' + esc(ex.name) + ' has nothing in it yet.' : ''}</label>` : ''}
      <div class="notice" data-loan="count">${countLine}</div>
      ${c.enter === 0 && c.done === 0 ? `<div class="notice" style="${red}"><b>None of these payments are in this company's bank accounts.</b> Check that you are in the right company, or import the bank statement first.</div>` : ''}
      ${plan.escrow ? `<div class="notice" style="${red}">This list has escrow amounts. Entering those is not built yet, so those payments are left out.</div>` : ''}
      ${!U.done && chosen && plan.check ? `<div class="notice" data-loan="check" style="${plan.check.match ? green : red}">${loanCheckText(plan.check, !plan.todo)}</div>` : ''}
      <div class="table-wrap" style="max-height:340px;overflow:auto;margin-top:10px;border:1px solid var(--line);border-radius:6px"><table><thead><tr><th>Date</th><th class="num">Payment</th><th class="num">Interest</th><th class="num">Paid down</th><th class="num">Balance after</th><th>In your bank account</th><th>What happens</th></tr></thead><tbody>
        ${plan.rows.slice(0, 200).map(r => `<tr${r.state === 'enter' ? '' : ' style="opacity:.7"'}><td class="num small">${usDate(r.date)}</td><td class="num">${money(r.paid)}</td><td class="num">${money(r.interest)}</td><td class="num">${money(r.principal)}</td><td class="num">${r.balance == null ? '' : money(r.balance)}</td><td class="small">${bankText(r)}</td><td class="small">${doText(r)}</td></tr>`).join('')}
      </tbody></table></div>
      ${L.payments.length > 200 ? `<p class="small muted">Showing first 200 of ${L.payments.length}.</p>` : ''}
      <div class="toolbar" style="margin-top:12px;margin-bottom:0">${U.done ? `<button class="btn primary" data-act="loanOpenAcct">Open the loan account</button><button class="btn" data-act="loanUndo">Undo</button>` : `<button class="btn primary" data-act="loanEnter"${block ? ' disabled' : ''}>${esc(label)}</button>`}<button class="btn" data-act="csvLoanClose">Close</button></div>
    </div>`;
  }
  // enter the plan: built again from the books as they are NOW, then everything in one go and one save
  function loanEnter(s) {
    const U = s.loanUi; if (!U || U.done) return;
    const plan = loanPlanFor(s), why = loanBlock(s, plan); if (why) { toast(why + '.'); return; }
    const made = U.target === 'new' ? { id: uid(), name: U.newName.trim(), type: 'liability', detail: 'loan', sys: '' } : null;
    const Lid = made ? made.id : U.target, fee = loanFeeCat(s), undo = { moved: [], added: [], made: made ? made.id : '' };
    if (made) S.accounts.push(made);
    let seq = Date.now(), n = 0;
    const add = t => { S.txns.push(t); undo.added.push(t.id); };
    if (U.openOn && plan.opening) add({ id: uid(), seq: 0, date: plan.opening.date, payee: 'Opening balance', memo: 'What was owed before the first payment in the bank\'s list', amount: -plan.opening.amount, accountId: Lid, categoryId: sysAcc('obe').id, source: 'opening' });
    plan.rows.filter(r => r.state === 'enter').forEach(r => {
      n++;
      if (r.payPart === 'point') { const t = S.txns.find(x => x.id === r.bank.id); undo.moved.push({ id: t.id, categoryId: t.categoryId, hadWhy: 'why' in t, why: t.why }); t.categoryId = Lid; delete t.why; }
      const memo = `Interest part of the ${usDate(r.date)} payment of ${money(r.paid)} (${money(r.principal)} paid the loan down).` + (r.balance != null ? ' Balance after: ' + money(r.balance) : '');
      if (r.intPart === 'add') add({ id: uid(), seq: seq++, date: r.date, payee: 'Loan interest', memo, amount: -r.interest, accountId: Lid, categoryId: U.intCat, fitid: r.key, source: 'loan' });
      if (r.latePart === 'add') add({ id: uid(), seq: seq++, date: r.date, payee: 'Loan late charge', memo: 'Late charge of the ' + usDate(r.date) + ' payment of ' + money(r.paid), amount: -r.late, accountId: Lid, categoryId: fee, fitid: r.key + ':late', source: 'loan' });
    });
    save();
    const after = loanPlanFor(s, Lid);   // the books as they are now: does the loan owe what the bank's list says?
    U.done = { n, check: after.check, accountId: Lid, undo }; U.target = Lid; U.auto = '';   // the new account is now a real one
    render();
    toast(n + ' loan payment' + (n === 1 ? '' : 's') + ' entered', 'Undo', () => loanUndo(s));
  }
  function loanUndo(s) {
    const U = s.loanUi, d = U && U.done; if (!d) return;
    d.undo.moved.forEach(m => { const t = S.txns.find(x => x.id === m.id); if (!t) return; t.categoryId = m.categoryId; if (m.hadWhy) t.why = m.why; else delete t.why; });
    const gone = new Set(d.undo.added); S.txns = S.txns.filter(t => !gone.has(t.id));
    const inUse = d.undo.made && S.txns.some(t => t.accountId === d.undo.made || t.categoryId === d.undo.made);   // something else was put in the new account meanwhile: keep it
    if (d.undo.made && !inUse) S.accounts = S.accounts.filter(a => a.id !== d.undo.made);
    save(); U.done = null; if (d.undo.made && !inUse) U.target = 'new';   // back to "New loan account…" with the name as typed
    render(); toast('Undone. The books are as they were.');
  }
  function csvPanel(s) {
    const c = s.csv, b = c.built, h = c.header, M = c.map;
    const opt = (sel, none) => (none ? `<option value="-1"${sel < 0 ? ' selected' : ''}>${esc(none)}</option>` : '') + h.names.map((n, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${esc(n)}</option>`).join('');
    const role = (r, label, none) => `<label class="field" style="min-width:150px;flex:1">${label}<select data-change="csvCol" data-role="${r}">${opt(M[r], none)}</select></label>`;
    const auto = s.csvAuto && acc(s.target), oc = csvOtherCompany(s);
    let html = `<div class="notice">${auto ? 'The file names an account ending <b>' + esc(s.last4) + '</b>, so <b>' + esc(auto.name) + '</b> was picked. Check that it is the right one. ' : 'A CSV file does not say which company or account it belongs to. '}You are importing into <b>${esc(S.company)}</b>. ${auto ? 'Compare' : 'Pick the account, then compare'} the first and last rows with your bank's page.</div>`;
    if (oc) html += `<div class="notice" style="border-color:var(--neg,#b42318);color:var(--neg,#b42318)"><b>This may be ${esc(oc)}'s file.</b> It names an account ending ${esc(s.last4)}. ${esc(S.company)} has no account ending ${esc(s.last4)}, but ${esc(oc)} does. If the file is theirs, switch to ${esc(oc)} (top left) and import it there.</div>`;
    html += `<div class="small" style="margin:8px 0">Read as: ${esc(window.LedgerCsv.readAs(h, M))} · <button class="link" data-act="csvCols">${c.open ? 'Hide columns' : 'Change columns'}</button></div>`;
    if (c.open) html += `<div class="notice">${M.sure ? '' : '<b>Please check these columns.</b> '}<div class="form-row" style="margin-top:8px">${role('date', 'Date')}${role('payee', 'Description', 'none')}${role('amount', 'Amount (one column, minus = out)', 'none')}${role('debit', 'Money out column', 'none')}${role('credit', 'Money in column', 'none')}${role('check', 'Check number', 'none')}${role('balance', 'Balance', 'none')}</div><div class="small muted" style="margin-top:6px">Use either one Amount column, or a Money out and a Money in column.</div></div>`;
    if (c.err) return html + `<div class="notice" style="border-color:var(--neg,#b42318);color:var(--neg,#b42318)">${esc(c.err)}</div>`;
    html += `<div class="small" style="margin:8px 0">${s.target ? '' : 'Pick the account first: a credit card file is read the other way round from a bank file. For now: '}${esc(b.assumed)} <button class="btn sm" data-act="csvSwap">These are backwards: swap money in and money out</button></div>`;
    (b.warn || []).forEach(w => { html += `<div class="notice" style="border-color:var(--neg,#b42318);color:var(--neg,#b42318)">${esc(w)}</div>`; });
    if (b.check.state === 'pass') html += `<div class="notice" style="border-color:var(--pos,#177245);color:var(--pos,#177245)"><b>✓ Checked against the running balance in the file: ${money(b.check.begin)} to ${money(b.check.end)}.</b></div>`;
    else if (b.check.state === 'fail') html += `<div class="notice" style="border-color:var(--neg,#b42318);color:var(--neg,#b42318)"><b>The running balance in the file does not follow the rows.</b> The first rows that do not follow are on file line${b.check.breaks.length > 1 ? 's' : ''} ${b.check.breaks.slice(0, 5).join(', ')}. A row may be missing or have the wrong sign. Look through the list before importing.</div>`;
    else html += `<div class="notice">This file has no running balance to check against, so compare the totals with your bank's page before importing.</div>`;
    if (b.skipped.length) html += `<div class="notice">${b.skipped.length} row${b.skipped.length === 1 ? ' had' : 's had'} no date or amount and ${b.skipped.length === 1 ? 'was' : 'were'} left out${b.skipped.slice(0, 3).map(k => `<div class="small">Line ${k.line}: ${esc(k.text)}</div>`).join('')}</div>`;
    if (b.pending) html += `<div class="notice">${b.pending} pending transaction${b.pending === 1 ? ' was' : 's were'} left out: import ${b.pending === 1 ? 'it' : 'them'} after ${b.pending === 1 ? 'it posts' : 'they post'}.</div>`;
    return html;
  }

  // a bank or card PDF statement → the same shape as a .QBO statement (read in this browser, no AI needed)
  let PDFJS = null;
  async function pdfToStmt(f) {
    if (!window.LedgerPdfStatement) throw new Error('the PDF reader did not load. Refresh the page and try again.');
    if (!PDFJS) { PDFJS = await import(new URL('vendor/pdf.min.js', document.baseURI).href); PDFJS.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', document.baseURI).href; }
    let r; try { r = await window.LedgerPdfStatement.readStatement(f, PDFJS); } catch (e) { throw new Error(/damaged/i.test(e.message) ? e.message : 'could not open this PDF (' + e.message + ')'); }
    if (window.LedgerScanned && window.LedgerScanned.looksScanned(r)) return await scannedToStmts(f, r.pages);
    if (!r.text || r.text < 200) throw new Error('this PDF is a scan or picture, so there is no text to read. Download the statement PDF from the bank\'s website instead.');
    if (!r.txns.length) throw new Error('no transactions found in this PDF. Is it a bank or credit card statement?');
    const txns = r.txns.map((t, i) => ({ date: t.date, payee: t.payee, memo: t.memo || '', amount: t.amount, fitid: 'pdf:' + t.date + ':' + t.amount.toFixed(2) + ':' + (t.checkNum || t.payee).slice(0, 24) + ':' + i, checkNum: t.checkNum || '' }));
    const bank = r.bankName ? r.bankName.replace(/\b\w/g, c => c.toUpperCase()) : '';
    return { source: 'pdf', kind: r.kind, last4: r.last4, acctId: 'pdf-' + (r.bankName || 'bank').toLowerCase().replace(/\W+/g, '') + '-' + (r.last4 || 'x'), org: bank, txns, fileName: f.name, file: f,
      newName: (bank ? bank + ' ' : '') + (r.kind === 'credit' ? 'Credit Card' : 'Checking') + (r.last4 ? ' •' + r.last4 : ''),
      ledgerBalance: r.end, ledgerDate: r.periodEnd || r.to, pdf: { ok: r.ok, diff: r.diff, begin: r.begin, end: r.end, warn: r.warn || [], pages: r.pages } };
  }
  // ---- scanned (picture-only) PDF statements: the AI PC reads each page picture; scanstmt.js adds everything up and checks it ----
  const pdfFitid = (t, i) => 'pdf:' + t.date + ':' + Number(t.amount).toFixed(2) + ':' + ((t.checkNum || t.payee || '') + '').slice(0, 24) + ':' + i;
  async function scannedToStmts(f, nPages) {
    const SV = window.ledgerServer, SC = window.LedgerScanned;
    if (!SV || !SV.post) throw new Error('reading a scanned PDF needs the AI PC, and works only on trivedipos.com/books. Download the statement PDF from the bank\'s website instead, or sign in there.');
    if (window.LedgerAI && !(await window.LedgerAI.ready())) throw new Error('this PDF is a scan, so reading it needs the AI computer, and AI is turned off for this company. Turn it on in Company & Backup, then add the PDF again.');
    let st; try { st = await SV.api('/api/ai/status'); } catch (e) { st = { ok: false }; }
    const wait = m => { const e = new Error(m); e.scanWait = true; return e; };
    if (!st.ok) throw wait('This PDF is a scan (only pictures), so the AI computer run by the person who runs this website has to read it, and it is not connected right now. This PDF waits here, and reading starts by itself when the AI computer is back.');
    if (st.hasVision === false) throw new Error('this PDF is a scan, and the AI computer does not have the picture-reading model yet. On the AI computer, run:  ollama pull qwen2.5vl:7b');
    const sc = viewState.import.scan = { name: f.name, page: 0, pages: nPages, msg: 'Opening the PDF…', cancel: false }; if (view === 'import') render();
    let res;
    try {
      const { doc } = await window.LedgerPdfStatement.openPdf(f, PDFJS);
      const h2 = viewState.ai && viewState.ai.h2;
      res = await SC.read({ doc, today: today(), post: (u, b) => SV.post(u, b), render: async pg => (await SC.renderPage(doc, pg, 1600, 0.85)).dataUrl, isCancelled: () => sc.cancel,
        readChecks: h2 && h2.readScannedChecks ? pg => h2.readScannedChecks(doc, pg, i => { sc.msg = 'The AI is reading check ' + i.n + ' of ' + i.of + ' on page ' + pg + '…'; if (view === 'import') render(); }, () => sc.cancel) : null,
        onProgress: i => { Object.assign(sc, { page: i.page, pages: i.pages, msg: i.msg }); if (view === 'import') render(); } });
    } catch (e) {
      if (e.offline) throw wait('The AI computer went offline while reading this scanned PDF (' + e.message + ') This PDF waits here, and reading starts again by itself.');
      if (e.tooOld) throw new Error('the Ledger Desk AI program on the AI computer is too old to read scanned statements. It updates itself when its new file is copied there (see ledger/ai-pc/README.md).');
      throw e;
    } finally { viewState.import.scan = null; }
    if (!res.statements.length || !res.statements.some(x => x.rows.length)) throw new Error('the AI could not find any transactions in this scanned PDF. Is it a bank or credit card statement? Try a clearer scan.');
    const many = res.statements.length > 1;
    return res.statements.map(r => {
      const bank = r.bank ? r.bank.replace(/\b\w/g, c => c.toUpperCase()) : '';
      const dates = r.rows.map(t => t.date).filter(Boolean).sort();
      const label = r.periodEnd ? new Date(r.periodEnd + 'T12:00:00').toLocaleString('en-US', { month: 'long', year: 'numeric' }) : '';
      const txns = r.rows.map(t => ({ date: t.date, payee: t.payee || '', memo: t.memo || '', amount: t.amount, fitid: '', checkNum: t.checkNum || '', _unsure: !!t.unsure, _why: t.unsureWhy || '' }));
      const stmt = { source: 'pdf', kind: r.kind, last4: r.last4, acctId: 'pdf-' + (r.bank || 'bank').toLowerCase().replace(/\W+/g, '') + '-' + (r.last4 || 'x'), org: bank, txns, fileName: f.name + (many && label ? ' · ' + label : ''), file: f,
        newName: (bank ? bank + ' ' : '') + (r.kind === 'credit' ? 'Credit Card' : 'Checking') + (r.last4 ? ' •' + r.last4 : ''), ledgerBalance: r.end, ledgerDate: r.periodEnd || dates[dates.length - 1] || today(), pdf: null,
        scan: { meta: { kind: r.kind, begin: r.begin, end: r.end, summary: r.summary, daily: r.daily, periodStart: r.periodStart, periodEnd: r.periodEnd }, warn: r.warn, pages: r.pages, checksAdded: r.checksAdded, confirmed: false } };
      scanRevalidate(stmt); return stmt;
    });
  }
  function scanRevalidate(s) {
    const m = s.scan.meta;
    s.scan.v = window.LedgerScanned.validate({ kind: s.kind, begin: m.begin, end: m.end, summary: m.summary, daily: m.daily, periodStart: m.periodStart, periodEnd: m.periodEnd,
      rows: s.txns.map(t => ({ date: t.date, payee: t.payee, amount: t.amount, checkNum: t.checkNum, unsure: t._unsure && !t._fixed, unsureWhy: t._why })) });
    s.scan.confirmed = false;
  }
  function scanPanel() {
    const im = viewState.import, sc = im.scan;
    return (sc ? `<div class="panel" style="margin-top:12px"><b>Reading ${esc(sc.name)}</b><p class="small" style="margin:6px 0"><span class="spin"></span>${esc(sc.msg)}${sc.cancel ? ' Stopping after this page…' : ''}</p>
      <progress value="${Math.max(0, sc.page - 1)}" max="${sc.pages || 1}" style="width:100%"></progress>
      <p class="small muted" style="margin:6px 0">This is a scanned PDF, so each page picture goes to the AI computer run by the person who runs this website to be read (about a minute a page). The website passes it along without saving it. Nothing is imported until you check it and click Import.</p>
      <button class="btn" data-act="scanCancel"${sc.cancel ? ' disabled' : ''}>Cancel</button></div>` : '') +
      im.waiting.map(w => `<div class="notice" data-wid="${w.id}"><b>${esc(w.file.name)}</b> is waiting for the AI computer.<div class="small" style="margin:6px 0">${esc(w.msg)}</div>
        <button class="btn sm primary" data-act="scanRetry">Try again now</button> <button class="btn sm" data-act="scanDrop">Remove</button></div>`).join('');
  }
  function scanNotice(s) {
    const v = s.scan.v, ico = { pass: '✓', fail: '✗', warn: '⚠', skip: '–' }, col = { pass: 'var(--pos,#177245)', warn: 'inherit', fail: 'var(--neg,#b42318)', unverified: 'inherit' }[v.level];
    const head = { pass: '✓ This statement balances.', warn: '⚠ This statement balances, with a few things to look at.', fail: 'This statement does NOT balance. ' + (v.flagged ? v.flagged + ' row' + (v.flagged === 1 ? ' is' : 's are') + ' marked below as possibly misread.' : 'Look through the rows below.'),
      unverified: 'Could not check this statement: no balances or totals could be read from it.' }[v.level];
    return `<div class="notice" style="border:1px solid ${v.level === 'pass' ? 'var(--pos,#177245)' : v.level === 'fail' ? 'var(--neg,#b42318)' : 'var(--line)'};color:${col}"><b>${head}</b>
      <div class="small" style="margin-top:6px;color:var(--ink)">Read from a scanned PDF by the AI computer. The AI copies the numbers and Ledger Desk adds them up, but handwriting-quality scans can still be misread. ${s.scan.pages.length} page${s.scan.pages.length === 1 ? '' : 's'}${s.scan.checksAdded ? ', ' + s.scan.checksAdded + ' check' + (s.scan.checksAdded === 1 ? '' : 's') + ' filled in from check pictures' : ''}.</div>
      <ul class="small" style="margin:8px 0 0 18px;padding:0;color:var(--ink)">${v.checks.map(c => `<li>${ico[c.state]} <b>${esc(c.label)}</b>: ${esc(c.detail)}</li>`).join('')}${v.hints.map(h => `<li>💡 ${esc(h)}</li>`).join('')}${s.scan.warn.map(w => `<li>⚠ ${esc(w)}</li>`).join('')}</ul>
      ${v.needsConfirm ? `<label class="small" style="display:flex;gap:8px;align-items:center;margin-top:10px;color:var(--ink)"><input type="checkbox" class="check" data-change="scanConfirm"${s.scan.confirmed ? ' checked' : ''}> I looked through the rows and want to import this statement even though it ${v.level === 'fail' ? 'does not balance' : 'could not be checked'}.</label>` : ''}</div>`;
  }
  function scanRows(s) {
    const sus = s.scan.v.suspects;
    return s.txns.map((t, i) => { const w = sus[i];
      return `<tr data-ri="${i}"${t._dup ? ' style="opacity:.45"' : w ? ' style="background:var(--warn-soft)"' : ''}><td><input type="date" data-change="scanDate" value="${esc(t.date)}" style="width:140px" aria-label="Date"></td>
        <td><input type="text" data-change="scanPayee" value="${esc(t.payee)}" style="width:100%;min-width:180px" aria-label="Payee">${t.memo ? `<div class="memo">${esc(t.memo)}</div>` : ''}${w ? `<div class="small neg" style="white-space:normal">⚠ ${w.why.map(esc).join(' ')}${w.fix ? ` <button class="link" data-act="scanFix" data-v="${w.fix.amount}">Use ${money(w.fix.amount)}</button>` : ''}</div>` : ''}</td>
        <td class="num"><input type="number" step="0.01" data-change="scanAmt" value="${t.amount}" style="width:110px" aria-label="Amount (minus is money out)"></td>
        <td class="small muted">${t._dup ? 'already imported or deleted' : ''}<button class="link" data-act="scanDel" title="Remove this row">✕</button></td></tr>`; }).join('');
  }
  let scanTimer = null;
  function scanPoll() {
    const im = viewState.import;
    if (!im.waiting.length) { clearInterval(scanTimer); scanTimer = null; return; }
    if (im.scan || im.busy || !window.ledgerServer) return;
    window.ledgerServer.api('/api/ai/status').then(st => { if (st.ok && !viewState.import.scan && !viewState.import.busy && viewState.import.waiting.length) { const w = viewState.import.waiting.splice(0, 1)[0]; readFiles([w.file]); } }, () => {});
  }
  function scanWatch() { if (!scanTimer && viewState.import.waiting.length) scanTimer = setInterval(scanPoll, 15000); }
  function pdfNotice(s) {
    if (s.scan) return scanNotice(s);
    const p = s.pdf; if (!p) return '';
    if (p.ok) return `<div class="notice" style="border-color:var(--pos,#177245);color:var(--pos,#177245)"><b>✓ Checked against the statement.</b> Beginning balance ${money(p.begin)} plus these ${s.txns.length} transactions equals the ending balance ${money(p.end)}.</div>`;
    if (p.diff != null) return `<div class="notice" style="border-color:var(--neg,#b42318);color:var(--neg,#b42318)"><b>These don't add up to the statement yet: off by ${money(Math.abs(p.diff))}.</b> The statement goes from ${money(p.begin)} to ${money(p.end)}. A transaction may be missing, read twice, or have the wrong sign. Look through the list below before importing, and fix or add anything afterwards in the account.</div>`;
    return `<div class="notice"><b>Couldn't check the total.</b> This PDF doesn't show a beginning and ending balance I can read, so look through the list below before importing.</div>`;
  }
  function dupCheck(s, targetId) {
    const existing = new Set(S.txns.filter(t => t.accountId === targetId).map(tkey).concat(S.deleted.filter(k => k.indexOf(targetId + '|') === 0)));
    let dup = 0;
    if (s.scan) {   // a scanned PDF may be read a little differently each time, so match what is already in the account by date and amount, one for one
      const have = S.txns.filter(t => t.accountId === targetId && t.source !== 'opening'), took = new Set();
      s.txns.forEach(t => { t._dup = false; if (!t.date) return; const o = have.find(x => !took.has(x.id) && Math.abs(x.amount - t.amount) < 0.005 && Math.abs(dayNum(x.date) - dayNum(t.date)) <= 3); if (o) { took.add(o.id); t._dup = true; dup++; } });
      return dup;
    }
    // the same transaction may already be here from the other kind of file (a PDF statement vs. the bank's QBO file)
    // (a scanned receipt is the same charge as its bank line too, so it is not entered a second time)
    const other = S.txns.filter(t => t.accountId === targetId && (s.source === 'csv' ? (t.source === 'qbo' || t.source === 'pdf' || t.source === 'scan') : s.source === 'pdf' ? t.source !== 'pdf' : (t.source === 'pdf' || t.source === 'csv' || t.source === 'scan')));
    // one for one, same amount: first the rows on the very same day, then what is left within 3 days (the nearest day wins),
    // so a payment that repeats every few days is not mistaken for the one before it
    const used = new Set();
    const pair = (t, maxGap) => {
      let best = null, gap = 99;
      for (const o of other) { if (used.has(o.id) || Math.abs(o.amount - t.amount) >= 0.005) continue; const g = Math.abs(dayNum(o.date) - dayNum(t.date)); if (g <= maxGap && g < gap) { best = o; gap = g; } }
      if (best) used.add(best.id);
      return best;
    };
    s.txns.forEach(t => { const k = tkey(Object.assign({}, t, { accountId: targetId })); t._dup = existing.has(k); existing.add(k); });
    s.txns.forEach(t => { if (!t._dup && pair(t, 0)) t._dup = true; });
    s.txns.forEach(t => { if (!t._dup && pair(t, 3)) t._dup = true; });
    dup = s.txns.filter(t => t._dup).length;
    return dup;
  }
  function importReview(stmts) {
    return stmts.map(s => {
      if (s.loan) return loanCard(s);
      const dup = s.target === 'new' || !s.target ? dupCheck(s, '__none__') : dupCheck(s, s.target);
      const fresh = s.txns.length - dup;
      const charges = s.txns.filter(t => t.amount < 0).reduce((a, t) => a - t.amount, 0), credits = s.txns.filter(t => t.amount > 0).reduce((a, t) => a + t.amount, 0);
      const dates = s.txns.map(t => t.date).sort();
      const owed = s.ledgerBalance == null ? '' : (s.kind === 'credit' ? Math.abs(s.ledgerBalance) : s.ledgerBalance).toFixed(2);
      return `<div class="stmt" data-key="${s.key}">
        <div class="stmt-head"><div><h2 style="margin:0">${s.source === 'csv' ? (!s.target ? 'CSV file' : s.kind === 'credit' ? 'Credit card statement (CSV)' : 'Bank statement (CSV)') : (s.kind === 'credit' ? 'Credit card' : 'Bank') + ' statement' + (s.source === 'pdf' ? ' (PDF)' : '')}${s.org ? ' · ' + esc(s.org) : ''}</h2>
          <div class="muted small">${esc(s.fileName)} · account ending ${esc(s.source === 'pdf' || s.source === 'csv' ? (s.last4 || '—') : ((s.acctId || '').slice(-4) || '—'))} · ${dates.length ? usDate(dates[0]) + ' – ' + usDate(dates[dates.length - 1]) : 'no transactions'}</div></div>
          <div class="num"><div>${s.txns.length} transactions</div><div class="small muted">${money(charges)} out · ${money(credits)} in</div></div></div>
        <div class="form-row" style="margin-top:12px">
          <label class="field">Import into<select data-change="impTarget">${s.source === 'csv' ? `<option value=""${!s.target ? ' selected' : ''}>Choose the account…</option>` : ''}<option value="new"${s.target === 'new' ? ' selected' : ''}>New account…</option>${sortAccs(registers()).map(a => `<option value="${a.id}"${s.target === a.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
          ${s.target === 'new' ? `<label class="field" style="flex:1;min-width:200px">New account name<input type="text" data-input="impName" value="${esc(s.newName)}"></label>` : ''}
          ${s.source === 'csv' && s.target === 'new' ? `<label class="field" style="min-width:160px">This is a<select data-change="csvKind"><option value="bank"${s.csv.newKind === 'bank' ? ' selected' : ''}>Bank account</option><option value="credit"${s.csv.newKind === 'credit' ? ' selected' : ''}>Credit card</option></select></label>` : ''}
        </div>
        ${s.target === 'new' && s.ledgerBalance != null ? `<div class="form-row" style="margin-top:10px">
          <label class="small" style="display:flex;gap:8px;align-items:center"><input type="checkbox" class="check" data-change="impOpen"${s.setOpening ? ' checked' : ''}> Match the statement balance of</label>
          <input type="number" step="0.01" data-input="impBal" value="${owed}" style="width:130px" aria-label="Statement balance"><span class="small muted">${s.kind === 'credit' ? 'owed' : ''} on ${usDate(s.ledgerDate)} (adds an opening balance entry)</span></div>` : ''}
        ${s.otherCo ? `<div class="notice" style="border-color:var(--neg,#b42318);color:var(--neg,#b42318)"><b>This account belongs to ${esc(s.otherCo)}.</b> It can't be imported into ${esc(S.company)}. Switch to ${esc(s.otherCo)} (top left) and import the file there.</div>` : ''}
        ${s.source === 'csv' ? csvPanel(s) : pdfNotice(s)}
        ${dup ? `<div class="notice">${dup} transaction${dup === 1 ? ' was' : 's were'} imported or deleted before and will be skipped.</div>` : ''}
        <div class="table-wrap" style="max-height:${s.scan ? 520 : 260}px;overflow:auto;margin-top:10px;border:1px solid var(--line);border-radius:6px"><table><thead><tr><th>Date</th><th>Payee</th><th class="num">${s.scan ? 'Amount (minus = money out)' : 'Amount'}</th><th></th></tr></thead><tbody>
          ${s.scan ? scanRows(s) : s.txns.slice(0, 200).map(t => `<tr${t._dup ? ' style="opacity:.45"' : ''}><td class="num small">${usDate(t.date)}</td><td>${esc(t.payee)}${t.memo ? `<div class="memo">${esc(t.memo)}</div>` : ''}</td><td class="num ${t.amount >= 0 ? 'pos' : ''}">${money(t.amount)}</td><td class="small muted">${t._dup ? 'already imported or deleted' : ''}</td></tr>`).join('')}
        </tbody></table></div>
        ${s.txns.length > 200 && !s.scan ? `<p class="small muted">Showing first 200 of ${s.txns.length}.</p>` : ''}
        ${s.scan ? `<div class="toolbar" style="margin:8px 0 0"><button class="btn sm" data-act="scanAdd">+ Add a missing transaction</button></div>` : ''}
        <div class="toolbar" style="margin-top:12px;margin-bottom:0"><button class="btn primary" data-act="doImport"${fresh && !s.otherCo && s.target && !(s.csv && s.csv.err) && !(s.scan && s.scan.v.needsConfirm && !s.scan.confirmed) ? '' : ' disabled'}>${s.otherCo ? 'Belongs to ' + esc(s.otherCo) : s.source === 'csv' && !s.target ? 'Choose the account first' : s.scan && s.scan.v.needsConfirm && !s.scan.confirmed ? 'Tick the box above to import' : fresh ? 'Import ' + fresh + ' transaction' + (fresh === 1 ? '' : 's') : 'Nothing new to import'}</button><button class="btn" data-act="cancelImport">Cancel</button></div>
      </div>`;
    }).join('');
  }
  function doImport(s) {
    let target;
    if (s.target === 'new') {
      target = { id: uid(), name: (s.newName || 'Imported account').trim(), type: s.kind === 'credit' ? 'liability' : 'asset', detail: s.kind === 'credit' ? 'credit' : 'bank', ofxId: s.source === 'csv' ? '' : s.acctId, sys: '' };
      S.accounts.push(target);
    } else { target = acc(s.target); if (!target.ofxId && s.source !== 'csv') target.ofxId = s.acctId; }
    dupCheck(s, target.id);
    const memo = memorized();
    let n = 0, auto = 0, seq = Date.now();
    const added = [];
    s.txns.forEach(t => {
      if (t._dup) return;
      nameFromMemo(t);   // also for lines added or edited in the review (scanned statements)
      const x = { id: uid(), seq: seq++, date: t.date, payee: t.payee, memo: t.memo, amount: t.amount, accountId: target.id, categoryId: '', fitid: t.fitid, origPayee: t.origPayee || t.payee, sic: t.sic || '', checkNum: t.checkNum || '', source: s.source || 'qbo' };
      if (autoSort(x, memo)) auto++;
      S.txns.push(x); added.push(x); n++;
    });
    if (s.target === 'new' && s.setOpening && s.balInput != null && !isNaN(s.balInput) && added.length) {
      const wantDebit = s.kind === 'credit' ? -Math.abs(s.balInput) : s.balInput;
      const upTo = s.ledgerDate || '9999';
      const have = added.filter(t => t.date <= upTo).reduce((a, t) => a + t.amount, 0);
      const diff = r2(wantDebit - have);
      if (diff) {
        const first = added.map(t => t.date).sort()[0];
        const d = new Date(+first.slice(0, 4), +first.slice(5, 7) - 1, +first.slice(8, 10) - 1);
        S.txns.push({ id: uid(), seq: 0, date: iso(d), payee: 'Opening balance', memo: 'Balance before first imported transaction', amount: diff, accountId: target.id, categoryId: sysAcc('obe').id, source: 'opening' });
      }
    }
    const matched = matchTransfers();
    save();
    return { n, auto, target, matched };
  }

  // ======================= ACCOUNTS =======================
  views.accounts = () => {
    const d = C.debits(accountingRows());
    const used = new Set(); S.txns.forEach(t => { used.add(t.accountId); used.add(t.categoryId); });
    const groups = ['asset', 'liability', 'equity', 'income', 'expense'];
    return aiCard() + sampleBanner() + `<div class="page-head"><div><h1>Chart of Accounts</h1><p class="sub">Balance sheet accounts show today's balance. Income and expense accounts show all-time totals.</p></div>
      <button class="btn primary" data-act="newAcct">New account</button></div>
      <div class="panel" style="padding:0"><div class="table-wrap"><table><thead><tr><th>Name</th><th>Type</th><th class="num">Balance</th><th></th></tr></thead><tbody>
      ${groups.map(g => {
        const list = sortAccs(S.accounts.filter(a => a.type === g));
        return `<tr><td colspan="4" style="background:var(--panel-2);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.05em">${TYPE_LABEL[g]}</td></tr>` +
          list.map(a => `<tr data-acct="${a.id}" class="acct-row" title="Double-click to see its transactions"><td><button class="link" data-act="openAcct" style="color:inherit;text-decoration:none;font:inherit;text-align:left">${esc(a.name)}</button>${a.sys ? ' <span class="chip">system</span>' : ''}${a.sample ? ' <span class="chip">sample</span>' : ''}</td>
            <td class="muted small">${TYPE_LABEL[a.type]}${DETAIL_LABEL[a.detail] ? ' · ' + DETAIL_LABEL[a.detail] : ''}${hasStores() && isRegAcc(a) && storeById(a.store) ? ' · <span class="chip">' + esc(storeName(a.store)) + '</span>' : ''}</td>
            <td class="num">${money(C.natural(a, d[a.id]))}</td>
            <td style="white-space:nowrap;text-align:right">${(a.type === 'asset' || a.type === 'liability') ? '<button class="btn sm" data-act="openReg">Transactions</button> ' : '<button class="btn sm" data-act="openAcct">Transactions</button> <button class="btn sm" data-act="openDetail">Report</button> '}<button class="btn sm" data-act="renameAcct">Rename</button>${!a.sys ? ` <button class="btn sm danger" data-act="delAcct" ${used.has(a.id) ? 'title="Has transactions"' : ''}>Delete</button>` : ''}</td></tr>`).join('');
      }).join('')}
      </tbody></table></div></div>`;
  };
  function acctModal(a) {
    const isNew = !a;
    a = a || { name: '', type: 'expense', detail: 'other' };
    modal(`<h2>${isNew ? 'New account' : 'Edit account'}</h2><div class="grid" style="gap:12px">
      <label class="field">Name<input type="text" id="aName" value="${esc(a.name)}"></label>
      ${isNew ? `<label class="field">Type<select id="aType">
        <option value="expense">Expense category</option><option value="income">Income category</option>
        <option value="liability:credit">Credit card</option><option value="asset:bank">Bank account (checking / savings)</option>
        <option value="liability:loan">Loan or line of credit</option><option value="asset:other">Other asset</option><option value="equity">Equity</option></select></label>` : ''}
      ${!isNew && (a.type === 'income' || a.type === 'expense') ? `<label class="field">Show on the Profit &amp; Loss under<select id="aPl">${(a.type === 'income' ? [['', 'Income'], ['otherinc', 'Other Income']] : [['', 'Expense'], ['cogs', 'Cost of Goods Sold'], ['otherexp', 'Other Expense']]).map(([v, l]) => `<option value="${v}"${plSection(a) === (v || (a.type === 'income' ? 'inc' : 'exp')) ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
      ${hasStores() && (isNew || isRegAcc(a)) ? `<label class="field" id="aStoreF">Store this account belongs to<select id="aStore">${storeOptions(a.store || '', 'No store (shared by the company)')}</select><span class="small muted">For a bank account or card used by one store. Everything in it counts for that store.</span></label>` : ''}
      <p class="small muted" style="margin:0">Tip: to make a sub-account, put the main account first with a colon, like <b>HOTEL SUPPLY:LAUNDRY SUPPLY</b>. The Profit &amp; Loss groups them with a total, like QuickBooks.</p>
      </div><p class="small muted" id="aErr"></p><div class="actions"><button class="btn" id="aCancel">Cancel</button><button class="btn primary" id="aSave">Save</button></div>`, card => {
      card.querySelector('#aCancel').onclick = closeModal;
      card.querySelector('#aSave').onclick = () => {
        const name = card.querySelector('#aName').value.trim();
        if (!name) { card.querySelector('#aErr').textContent = 'Enter a name.'; return; }
        if (S.accounts.some(x => x.name.toLowerCase() === name.toLowerCase() && x.id !== a.id)) { card.querySelector('#aErr').textContent = 'An account with that name already exists.'; return; }
        const as = card.querySelector('#aStore'), storeV = as ? as.value : '';
        if (isNew) { const [type, detail] = card.querySelector('#aType').value.split(':'); const na = { id: uid(), name, type, detail: detail || 'other', sys: '' }; if (storeV && isRegAcc(na)) na.store = storeV; S.accounts.push(na); }
        else { acc(a.id).name = name; const pl = card.querySelector('#aPl'); if (pl) acc(a.id).pl = pl.value; if (as) { if (storeV) acc(a.id).store = storeV; else delete acc(a.id).store; } }
        save(); closeModal(); render(); toast(isNew ? 'Account created' : 'Account saved');
      };
    });
  }

  // ---------------- transfer matching ----------------
  // A card payment shows up twice: +amount on the card and −amount at the bank. We keep one side,
  // point its category at the other account, and hide the other side so it isn't counted twice.
  const dayNum = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
  const isOpenSide = t => isUncat(t) || t.categoryId === depAcc().id;
  function matchTransfers() {
    const card = cardPay();   // credit card payments first; the lines it holds back are not guessed at here
    const regs = new Set(registers().map(a => a.id));
    const pool = S.txns.filter(t => !t.ignored && !t.matchOf && !t.transferWith && !lockedOn(t.date) && regs.has(t.accountId) && t.source !== 'income' && t.source !== 'opening' && t.source !== 'qb' && !card.hold.has(t.id));
    const byAmt = {};
    pool.forEach(t => { const k = Math.abs(t.amount).toFixed(2); (byAmt[k] = byAmt[k] || []).push(t); });
    const used = new Set(); let n = 0;
    pool.slice().sort((a, b) => a.date.localeCompare(b.date)).forEach(a => {
      if (used.has(a.id)) return;
      let best = null, bestGap = 99;
      (byAmt[Math.abs(a.amount).toFixed(2)] || []).forEach(b => {
        if (b === a || used.has(b.id) || b.accountId === a.accountId || r2(a.amount + b.amount) !== 0) return;
        const gap = Math.abs(dayNum(a.date) - dayNum(b.date)); if (gap > 7) return;
        const linked = a.categoryId === b.accountId || b.categoryId === a.accountId;
        if (!linked) {
          if (!isOpenSide(a) || !isOpenSide(b)) return;
          if (!M.looksLikeTransfer(a.payee, a.memo) && !M.looksLikeTransfer(b.payee, b.memo)) return;
        }
        if (gap < bestGap) { best = b; bestGap = gap; }
      });
      if (!best) return;
      // Keep the side you already pointed at the other account; otherwise keep the money-out side (from the bank)
      let keep = a, hide = best;
      if (best.categoryId === a.accountId && a.categoryId !== best.accountId) { keep = best; hide = a; }
      else if (a.categoryId !== best.accountId && best.amount < 0) { keep = best; hide = a; }
      keep.categoryId = hide.accountId; keep.transferWith = hide.id; keep.why = 'Matched with ' + ((acc(hide.accountId) || {}).name || 'the other account');
      hide.ignored = true; hide.matchOf = keep.id;
      used.add(a.id); used.add(best.id); n++;
    });
    return n + card.matched;
  }
  function unmatch(id) {
    const t = S.txns.find(x => x.id === id); if (!t) return;
    const keep = t.matchOf ? S.txns.find(x => x.id === t.matchOf) : t;
    const hide = t.transferWith ? S.txns.find(x => x.id === t.transferWith) : t.matchOf ? t : null;
    if (keep) { delete keep.transferWith; if (hide && keep.categoryId === hide.accountId) keep.categoryId = defaultCat(keep); delete keep.why; }
    if (hide) { delete hide.matchOf; hide.ignored = false; }
    if (CP) CP.leave(S, [keep, hide].filter(Boolean).map(x => x.id));   // never put these two together again by itself
    save(); render(); toast('Unmatched. Both transactions are back to review.');
  }

  // ---------------- ignore & delete ----------------
  function ignoreTxns(ids, flag) {
    if (!flag && ids.length === 1) { const t = S.txns.find(x => x.id === ids[0]); if (t && t.matchOf) { unmatch(t.id); return; } }
    const set = new Set(ids); let n = 0;
    S.txns.forEach(t => { if (set.has(t.id) && !!t.ignored !== flag) { t.ignored = flag; n++; } });
    save(); render();
    if (flag) toast(n + ' transaction' + (n === 1 ? '' : 's') + ' ignored. They stay on file but are left out of balances and reports.', 'Undo', () => ignoreTxns(ids, false));
    else toast(n + ' transaction' + (n === 1 ? '' : 's') + ' restored');
  }
  function deleteTxns(ids) {
    const set = new Set(ids);
    const gone = S.txns.filter(t => set.has(t.id));
    if (!gone.length) return;
    const keys = gone.filter(t => t.source === 'qbo' || t.source === 'csv').map(tkey);
    gone.forEach(g => {
      const partner = S.txns.find(x => !set.has(x.id) && (x.id === g.transferWith || x.id === g.matchOf));
      if (partner && g.transferWith) { delete partner.matchOf; partner.ignored = false; }
      if (partner && g.matchOf) delete partner.transferWith;
    });
    S.txns = S.txns.filter(t => !set.has(t.id));
    S.deleted = S.deleted.concat(keys);
    if (window.ledgerPhotos && window.ledgerPhotos.deleted) window.ledgerPhotos.deleted(gone);   // their photos go once Undo is gone
    ids.forEach(id => viewState.register.sel.delete(id));
    save(); render();
    toast((gone.length === 1 ? '“' + gone[0].payee + '” deleted' : gone.length + ' transactions deleted') + (keys.length ? '. Re-importing won\'t bring ' + (gone.length === 1 ? 'it' : 'them') + ' back.' : ''), 'Undo', () => {
      S.txns = S.txns.concat(gone);
      const ks = new Set(keys); S.deleted = S.deleted.filter(k => !ks.has(k));
      save(); render(); toast('Restored');
    });
  }

  // ---------------- record income (separate from bank deposits) ----------------
  function incomeModal(t, draft = {}) {
    const isNew = !t;
    const incs = S.accounts.filter(a => a.type === 'income' && !a.sys);
    t = t || { date: today(), payee: draft.payee || '', memo: draft.memo || '', amount: draft.amount || 0, accountId: depAcc().id, categoryId: (incs.find(a => a.name === 'Sales') || incs[0] || {}).id };
    const banks = sortAccs(S.accounts.filter(a => a.type === 'asset' && !a.archived));
    modal(`<h2>${isNew ? 'Record income' : 'Edit income'}</h2>
      <p class="small muted" style="margin-top:0">Only income you record here shows on your Profit &amp; Loss. Imported bank deposits are never counted as income.</p>
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:12px">
        <label class="field">Date<input type="date" id="iDate" value="${t.date}"></label>
        <label class="field">Amount<input type="number" step="0.01" min="0" id="iAmt" value="${t.amount ? t.amount.toFixed(2) : ''}" placeholder="0.00"></label>
        <label class="field" style="grid-column:1/-1">Received from<input type="text" id="iPayee" value="${esc(t.payee)}" placeholder="Customer or source"></label>
        <label class="field" style="grid-column:1/-1">Income category<select id="iCat">${sortAccs(S.accounts.filter(a => a.type === 'income' && !a.archived)).map(a => `<option value="${a.id}"${a.id === t.categoryId ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
        <label class="field" style="grid-column:1/-1">Where is the money?<select id="iWhere">
          <option value="${depAcc().id}"${t.accountId === depAcc().id ? ' selected' : ''}>Already in a bank deposit (bank balance stays the same)</option>
          ${banks.map(a => `<option value="${a.id}"${t.accountId === a.id ? ' selected' : ''}>Add to ${esc(a.name)} (cash or a deposit not imported)</option>`).join('')}</select></label>
        <label class="field" style="grid-column:1/-1">Memo<input type="text" id="iMemo" value="${esc(t.memo)}" placeholder="Invoice number, notes"></label>
        ${hasStores() ? `<label class="field" style="grid-column:1/-1">Store<select id="iStore">${storeOptions(t.store && storeById(t.store) ? t.store : (isNew && storeById(viewState.register.store) ? viewState.register.store : ''), 'No store (or the bank account\'s store)')}</select></label>` : ''}
      </div><p class="small muted" id="iErr"></p>
      <div class="actions">${isNew ? '' : '<button class="btn danger" id="iDel" style="margin-right:auto">Delete</button>'}<button class="btn" id="iCancel">Cancel</button><button class="btn primary" id="iSave">Save income</button></div>`, card => {
      card.querySelector('#iCancel').onclick = closeModal;
      if (!isNew) card.querySelector('#iDel').onclick = () => { closeModal(); deleteTxns([t.id]); };
      card.querySelector('#iSave').onclick = () => {
        const amt = r2(parseFloat(card.querySelector('#iAmt').value) || 0), err = card.querySelector('#iErr');
        if (!card.querySelector('#iDate').value) { err.textContent = 'Enter a date.'; return; }
        if (amt <= 0) { err.textContent = 'Enter the amount received.'; return; }
        if (!card.querySelector('#iCat').value) { err.textContent = 'Create an income category first (Chart of Accounts).'; return; }
        const x = isNew ? { id: uid(), seq: Date.now(), source: 'income' } : S.txns.find(z => z.id === t.id);
        if (!x) { err.textContent = 'This income entry is no longer available.'; return; }
        const income = { ...x, date: card.querySelector('#iDate').value, payee: card.querySelector('#iPayee').value.trim() || 'Income', memo: card.querySelector('#iMemo').value.trim(), amount: amt, accountId: card.querySelector('#iWhere').value, categoryId: card.querySelector('#iCat').value };
        const issue = isNew ? draft.prepare?.(income) : '';
        if (issue) { err.textContent = issue; return; }
        Object.assign(x, income);
        const is = card.querySelector('#iStore'); if (is) { if (is.value) x.store = is.value; else delete x.store; }
        if (isNew) S.txns.push(x);
        save(); closeModal(); render(); toast(isNew ? 'Income recorded' : 'Income saved');
      };
    });
  }

  // ======================= RULES =======================
  views.rules = () => sampleBanner() + `<div class="page-head"><div><h1>Bank Rules</h1><p class="sub">Rules run on every import, top to bottom. The first match wins. Payees you've categorized before are also remembered automatically.</p></div>
    <div class="toolbar" style="margin:0"><button class="btn" data-act="runRules">Apply to uncategorized</button><button class="btn primary" data-act="newRule">New rule</button></div></div>
    <div class="panel" style="padding:0">${S.rules.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>Payee contains</th><th>Applies to</th><th>Category</th><th>Rename to</th><th></th></tr></thead><tbody>
    ${S.rules.map((r, i) => `<tr data-rule="${r.id}"><td class="num small muted">${i + 1}</td><td><b>${esc(r.match)}</b></td><td class="small">${r.sign === 'out' ? 'Money out' : r.sign === 'in' ? 'Money in' : 'Both'}</td><td>${esc((acc(r.categoryId) || { name: '(deleted account)' }).name)}</td><td class="small">${esc(r.rename || '')}</td>
      <td style="white-space:nowrap;text-align:right"><button class="btn sm" data-act="ruleUp" ${i ? '' : 'disabled'} aria-label="Move up">↑</button> <button class="btn sm" data-act="editRule">Edit</button> <button class="btn sm danger" data-act="delRule">Delete</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">No rules yet. ' + (matchMedia('(max-width: 600px)').matches ? 'Tap a transaction, then tick <b>Always do this</b> when you pick its category.' : 'Click <b>Rule</b> next to any transaction to create one from its payee.') + '</div>'}</div>`;

  // ======================= REPORTS =======================
  function reportRange() {
    const st = viewState.reports;
    if (st.range === 'custom') return [st.from, st.to];
    const r = ranges()[st.range]; return [r[1], r[2]];
  }
  views.reports = () => {
    const st = viewState.reports, R = ranges();
    const [from, to] = reportRange();
    const label = st.range === 'custom' ? (usDate(from) || 'Start') + ' – ' + (usDate(to) || 'today') : R[st.range][0] + (from ? ' (' + usDate(from) + ' – ' + usDate(to) + ')' : '');
    const asOf = st.tab === 'bs' || st.tab === 'trial';
    let body = '';
    if (st.tab === 'pl') body = plReport(from, to, label);
    if (st.tab === 'bs') body = bsReport(to || '9999-12-31');
    if (st.tab === 'trial') body = trialBalanceReport(to || today(), st.store);
    if (st.tab === 'ledger') body = generalLedgerReport(from, to, label, st.store);
    if (st.tab === 'spend') body = spendReport(from, to, label);
    if (st.tab === 'trend') body = `<div class="panel chart"><div class="page-head" style="margin:0 0 8px"><h2 style="margin:0">Income vs. expenses · ${esc(label)}${hasStores() && st.store !== 'all' && st.store !== 'cols' ? ' · ' + esc(st.store ? storeName(st.store) : 'No store') : ''}</h2><div class="legend"><span><i style="background:var(--bar-a)"></i>Income</span><span><i style="background:var(--bar-b)"></i>Expenses</span></div></div>${monthlyChart(12, from || firstDate(), to || today(), st.store)}</div>`;
    if (st.tab === 'detail') body = detailReport(from, to, label);
    return sampleBanner() + `<div class="page-head"><div><h1>Reports</h1><p class="sub">${esc(S.company)}</p></div>
      <div class="toolbar" style="margin:0">
        ${asOf ? `<label class="small muted" style="display:flex;gap:6px;align-items:center">As of <input type="date" id="rTo" data-change="rAsOf" value="${to || today()}"></label>` :
        `<select id="rRange" data-change="rRange" aria-label="Report period">${Object.entries(R).map(([k, v]) => `<option value="${k}"${st.range === k ? ' selected' : ''}>${v[0]}</option>`).join('')}<option value="custom"${st.range === 'custom' ? ' selected' : ''}>Custom…</option></select>
        ${st.range === 'custom' ? `<input type="date" id="rFrom" data-change="rFrom" value="${st.from}" aria-label="From"><input type="date" id="rTo2" data-change="rTo" value="${st.to}" aria-label="To">` : ''}`}
        ${hasStores() ? `<select id="rStore" data-change="rStore" aria-label="Store"><option value="all"${st.store === 'all' ? ' selected' : ''}>All stores (total)</option>${st.tab === 'pl' || st.tab === 'bs' ? `<option value="cols"${st.store === 'cols' ? ' selected' : ''}>Each store in its own column</option>` : ''}${stores().map(x => `<option value="${x.id}"${st.store === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}<option value=""${st.store === '' ? ' selected' : ''}>No store</option></select>` : ''}
        ${st.tab !== 'trend' ? '<button class="btn primary" data-act="exportXlsx">Download Excel</button><button class="btn" data-act="exportReport">CSV</button>' : ''}</div></div>
      <div class="tabs">${REPORT_TABS.map(([k, l]) => `<button data-act="rTab" data-tab="${k}" class="${st.tab === k ? 'on' : ''}" aria-pressed="${st.tab === k}">${l}</button>`).join('')}</div>${body}`;
  };
  function firstDate() { return S.txns.concat(journals()).reduce((m, t) => t.date < m ? t.date : m, today()); }
  let lastReportCSV = [];
  function plData(from, to, list) {
    const d = C.debits(list || accountingRows(), { from, to });
    const line = type => sortAccs(S.accounts.filter(a => a.type === type)).map(a => ({ a, v: C.natural(a, d[a.id]) })).filter(x => Math.abs(x.v) >= 0.005);
    const inc = line('income'), exp = line('expense');
    const ti = inc.reduce((s, x) => s + x.v, 0), te = exp.reduce((s, x) => s + x.v, 0);
    return { inc, exp, ti, te, net: r2(ti - te) };
  }
  // Which part of the Profit & Loss an account goes in (QuickBooks layout)
  function plSection(a) {
    if (a.pl) return a.pl;
    const q = String(a.qbType || '');
    if (a.type === 'income') return /other income/i.test(q) ? 'otherinc' : 'inc';
    if (/cost of goods/i.test(q) || /^(cost of goods sold|cogs)$/i.test(a.name)) return 'cogs';
    if (/other expense/i.test(q)) return 'otherexp';
    return 'exp';
  }
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function qbDates(from, to) {
    from = from || firstDate(); to = to || today();
    const [fy, fm, fd] = from.split('-').map(Number), [ty, tm, td] = to.split('-').map(Number);
    const long = fy === ty ? `${MONTHS_LONG[fm - 1]} ${fd} through ${MONTHS_LONG[tm - 1]} ${td}, ${ty}` : `${MONTHS_LONG[fm - 1]} ${fd}, ${fy} through ${MONTHS_LONG[tm - 1]} ${td}, ${ty}`;
    const short = `${MONTHS_SHORT[fm - 1]} ${fd}${fy === ty ? '' : ', ' + String(fy).slice(2)} - ${MONTHS_SHORT[tm - 1]} ${td}, ${String(ty).slice(2)}`;
    return { long, short };
  }
  // Rows of a QuickBooks-style Profit & Loss: sections, sub-accounts (Parent:Child) with "Parent - Other" and "Total Parent"
  function plRows(from, to, colTxns) {
    colTxns = colTxns || [accountingRows()];
    const ds = colTxns.map(l => C.debits(l, { from, to })), N = ds.length;
    const Z = () => new Array(N).fill(0), add = (a, b) => a.map((x, i) => x + b[i]), sub = (a, b) => a.map((x, i) => x - b[i]);
    const nz = vs => vs.some(x => Math.abs(x) >= 0.005);
    const sec = { inc: [], cogs: [], exp: [], otherinc: [], otherexp: [] };
    S.accounts.filter(a => a.type === 'income' || a.type === 'expense').forEach(a => { const vs = ds.map(d => C.natural(a, d[a.id])); if (nz(vs)) sec[plSection(a)].push({ a, vs }); });
    const tree = list => {
      const root = { kids: {}, own: Z(), id: null };
      list.forEach(({ a, vs }) => {
        const path = a.name.split(':').map(x => x.trim()).filter(Boolean); let n = root;
        path.forEach((p, i) => { n = n.kids[p.toLowerCase()] || (n.kids[p.toLowerCase()] = { name: p, kids: {}, own: Z(), id: null }); if (i === path.length - 1) { n.own = add(n.own, vs); n.id = a.id; } });
      });
      return root;
    };
    const sum = n => Object.values(n.kids).reduce((s, k) => add(s, sum(k)), n.own);
    const sorted = n => Object.values(n.kids).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    const rows = [];
    const emit = (n, lvl) => {
      const kids = sorted(n).filter(k => nz(sum(k)));
      if (!kids.length) { rows.push({ kind: 'acct', label: n.name, vs: n.own, lvl, id: n.id }); return; }
      rows.push({ kind: 'head', label: n.name, lvl, id: n.id });
      kids.forEach(k => emit(k, lvl + 1));
      if (nz(n.own)) rows.push({ kind: 'acct', label: n.name + ' - Other', vs: n.own, lvl: lvl + 1, id: n.id });
      rows.push({ kind: 'total', label: 'Total ' + n.name, vs: sum(n), lvl });
    };
    const block = (title, list, totalLabel, lvl) => { const t = tree(list); rows.push({ kind: 'head', label: title, lvl }); sorted(t).filter(k => nz(sum(k))).forEach(k => emit(k, lvl + 1)); const vs = list.reduce((s, x) => add(s, x.vs), Z()); rows.push({ kind: 'total', label: totalLabel, vs, lvl }); return vs; };
    rows.push({ kind: 'head', label: 'Ordinary Income/Expense', lvl: 0 });
    const ti = block('Income', sec.inc, 'Total Income', 1);
    const tc = sec.cogs.length ? block('Cost of Goods Sold', sec.cogs, 'Total COGS', 1) : Z();
    rows.push({ kind: 'total', label: 'Gross Profit', vs: sub(ti, tc), lvl: 1, plain: true });
    const te = block('Expense', sec.exp, 'Total Expense', 1);
    const noi = sub(sub(ti, tc), te);
    rows.push({ kind: 'total', label: 'Net Ordinary Income', vs: noi, lvl: 0 });
    let noth = Z();
    if (sec.otherinc.length || sec.otherexp.length) {
      rows.push({ kind: 'head', label: 'Other Income/Expense', lvl: 0 });
      const toi = sec.otherinc.length ? block('Other Income', sec.otherinc, 'Total Other Income', 1) : Z();
      const toe = sec.otherexp.length ? block('Other Expense', sec.otherexp, 'Total Other Expense', 1) : Z();
      noth = sub(toi, toe); rows.push({ kind: 'total', label: 'Net Other Income', vs: noth, lvl: 0 });
    }
    const net = add(noi, noth);
    rows.push({ kind: 'grand', label: 'Net Income', vs: net, lvl: 0 });
    rows.forEach(r => { if (r.vs) r.v = r.vs[N - 1]; });
    return { rows, ti: ti[N - 1], tc: tc[N - 1], te: te[N - 1], net: r2(net[N - 1]), nets: net.map(r2) };
  }
  // The store columns for a report: one per store (plus "No store" when it has activity) and TOTAL
  function storeCols(hasActivity) {
    const lv = accountingRows(), cols = stores().map(x => ({ label: x.name, id: x.id, txns: lv.filter(t => storeOf(t) === x.id) }));
    const none = lv.filter(t => !storeOf(t));
    if (hasActivity(none)) cols.push({ label: 'No store', id: '', txns: none });
    cols.push({ label: 'TOTAL', id: 'all', txns: lv, total: true });
    return cols;
  }
  const xlCol = i => String.fromCharCode(65 + i);
  let lastReportXLSX = null;
  function plReport(from, to, label) {
    const dt = qbDates(from, to), pick = hasStores() ? viewState.reports.store : 'all';
    const isPLAccount = id => ['income', 'expense'].includes(acc(id)?.type);
    const isPL = t => t.lines ? t.lines.some(line => isPLAccount(line.accountId)) : isPLAccount(t.categoryId) || isPLAccount(t.accountId);
    const cols = pick === 'cols' ? storeCols(list => list.some(t => isPL(t) && (!from || t.date >= from) && (!to || t.date <= to)))
      : [{ label: dt.short, txns: accountingRows(pick) }];
    const p = plRows(from, to, cols.map(c => c.txns)), N = cols.length;
    const sub = pick === 'cols' ? 'By store' : pick !== 'all' && hasStores() ? 'Store: ' + (pick ? storeName(pick) : 'No store') : '';
    const heads = pick === 'cols' ? cols.map(c => c.label) : [dt.short];
    lastReportCSV = [[S.company], ['Profit & Loss'], [dt.long + (sub ? ' · ' + sub : '')], [''].concat(heads)].concat(p.rows.map(r => ['    '.repeat(r.lvl) + r.label].concat(r.vs ? r.vs.map(v => v.toFixed(2)) : [])));
    const last = xlCol(N);
    lastReportXLSX = { name: S.company + ' Profit & Loss ' + (pick === 'cols' ? 'by store ' : pick !== 'all' && hasStores() ? (pick ? storeName(pick) : 'No store') + ' ' : '') + dt.short.replace(/,/g, ''), sheet: 'Profit & Loss', cols: [52].concat(new Array(N).fill(N > 1 ? 15 : 18)), grid: false, merges: ['A1:' + last + '1', 'A2:' + last + '2', 'A3:' + last + '3'],
      rows: [[{ v: S.company, s: 'title' }], [{ v: 'Profit & Loss', s: 'title' }], [{ v: dt.long + (sub ? ' · ' + sub : ''), s: 'subtitle' }], [], [null].concat(heads.map(h => ({ v: h, s: 'colHead' })))].concat(p.rows.map(r => {
        const bold = r.kind !== 'acct';
        const ls = r.lvl === 0 ? (bold ? 'bold' : '') : (bold ? 'bold' + Math.min(3, r.lvl) : 'indent' + Math.min(4, r.lvl));
        const ms = r.kind === 'grand' ? 'moneyGrand' : r.kind === 'total' && !r.plain ? 'moneyTotal' : bold ? 'moneyBold' : 'money';
        return [{ v: r.label, s: ls }].concat(r.vs ? r.vs.map(v => ({ v: r2(v), s: ms })) : []);
      })) };
    const row = r => `<tr class="pl-${r.kind}${r.plain ? ' pl-plain' : ''}"><td style="padding-left:${10 + r.lvl * 18}px">${r.kind === 'acct' && r.id ? `<button class="link" style="color:inherit;text-decoration:none;text-align:left;font:inherit" data-act="drill" data-acct="${r.id}">${esc(r.label)}</button>` : esc(r.label)}</td>${r.vs ? r.vs.map(v => `<td class="num"><span>${money(v).replace('$', '')}</span></td>`).join('') : heads.map(() => '<td class="num"></td>').join('')}</tr>`;
    return `<div class="panel report qb-report${N > 2 ? ' multi' : ''}"><div style="text-align:center"><div style="font-size:18px;font-weight:700">${esc(S.company)}</div><div style="font-size:17px;font-weight:700">Profit &amp; Loss</div><div style="font-weight:600">${esc(dt.long)}</div>${sub ? `<div class="muted">${esc(sub)}</div>` : ''}</div>
      <div class="table-wrap"><table class="qb-table"><thead><tr><th></th>${heads.map(h => `<th class="num">${esc(h)}</th>`).join('')}</tr></thead><tbody>${p.rows.map(row).join('')}</tbody></table></div>
      <p class="small muted" style="margin:10px 0 0">Click an account to see its transactions. Sub-accounts come from names like HOTEL SUPPLY:LAUNDRY SUPPLY. To move an account to Cost of Goods Sold or Other Income/Expense, use Chart of Accounts › Rename.${hasStores() ? ' A transaction counts for its bank or card account\'s store unless you picked another store for it.' : ''}</p></div>`;
  }
  function bsReport(asOf) {
    const pick = hasStores() ? viewState.reports.store : 'all';
    if (pick !== 'all') return bsStores(asOf, pick);
    const d = C.debits(accountingRows(), { to: asOf });
    const line = type => sortAccs(S.accounts.filter(a => a.type === type)).map(a => ({ a, v: C.natural(a, d[a.id]) })).filter(x => Math.abs(x.v) >= 0.005);
    const as = line('asset'), li = line('liability'), eq = line('equity');
    let ni = 0; S.accounts.forEach(a => { if (a.type === 'income') ni += C.natural(a, d[a.id]); if (a.type === 'expense') ni -= C.natural(a, d[a.id]); });
    const ta = as.reduce((s, x) => s + x.v, 0), tl = li.reduce((s, x) => s + x.v, 0), te = eq.reduce((s, x) => s + x.v, 0) + ni;
    lastReportCSV = [['Balance Sheet', 'As of ' + usDate(asOf)], [], ['Assets']].concat(as.map(x => [x.a.name, x.v.toFixed(2)]), [['Total Assets', ta.toFixed(2)], [], ['Liabilities']], li.map(x => [x.a.name, x.v.toFixed(2)]), [['Total Liabilities', tl.toFixed(2)], [], ['Equity']], eq.map(x => [x.a.name, x.v.toFixed(2)]), [['Net Income (retained)', ni.toFixed(2)], ['Total Equity', te.toFixed(2)], ['Total Liabilities and Equity', (tl + te).toFixed(2)]]);
    const ln = x => `<div class="line"><span class="name">${esc(x.a.name)}</span><span class="num">${money(x.v)}</span></div>`;
    return `<div class="panel report"><h2 style="text-align:center;margin-bottom:0">${esc(S.company)}</h2><div style="text-align:center" class="muted small">Balance Sheet · as of ${usDate(asOf > '9000' ? today() : asOf)}</div>
      <h3>Assets</h3>${as.map(ln).join('') || '<div class="line muted">None</div>'}<div class="line grand"><span>Total Assets</span><span class="num">${money(ta)}</span></div>
      <h3>Liabilities</h3>${li.map(ln).join('') || '<div class="line muted">None</div>'}<div class="line total"><span>Total Liabilities</span><span class="num">${money(tl)}</span></div>
      <h3>Equity</h3>${eq.map(ln).join('')}<div class="line"><span class="name">Net Income (retained earnings)</span><span class="num">${money(ni)}</span></div><div class="line total"><span>Total Equity</span><span class="num">${money(te)}</span></div>
      <div class="line grand"><span>Total Liabilities and Equity</span><span class="num">${money(tl + te)}</span></div>
      ${Math.abs(ta - tl - te) > 0.009 ? '<div class="notice">Out of balance by ' + money(ta - tl - te) + '.</div>' : ''}</div>`;
  }
  // Balance sheet by store: bank, card and loan accounts belong to their home store; accounts without a store are company-wide.
  // Each store's equity is what's left (money the owner put in or took out, and transfers between stores), so every column balances.
  function bsStores(asOf, pick) {
    const lv = accountingRows().filter(t => t.date <= asOf), d = C.debits(lv);
    const home = a => storeById(a.store) ? a.store : '';
    let cols = stores().map(x => ({ label: x.name, id: x.id })).concat([{ label: 'Company-wide', id: '' }]);
    if (pick !== 'cols') cols = cols.filter(c => c.id === pick);
    const N = cols.length + (pick === 'cols' ? 1 : 0);
    const val = (a, ci) => { if (ci === cols.length) return C.natural(a, d[a.id]); return home(a) === cols[ci].id ? C.natural(a, d[a.id]) : 0; };
    const nz = vs => vs.some(x => Math.abs(x) >= 0.005), idx = [...Array(N).keys()];
    const lines = type => sortAccs(S.accounts.filter(a => a.type === type && (type !== 'equity'))).map(a => ({ a, vs: idx.map(i => val(a, i)) })).filter(x => nz(x.vs));
    const as = lines('asset'), li = lines('liability');
    const tot = list => idx.map(i => list.reduce((s, x) => s + x.vs[i], 0));
    const ta = tot(as), tl = tot(li);
    // net income per column comes from each transaction's store
    const ni = idx.map(i => {
      const list = i === cols.length ? lv : lv.filter(t => storeOf(t) === cols[i].id), dd = C.debits(list);
      let v = 0; S.accounts.forEach(a => { if (a.type === 'income') v += C.natural(a, dd[a.id]); if (a.type === 'expense') v -= C.natural(a, dd[a.id]); }); return v;
    });
    // Equity accounts (owner's equity, draws) are company-wide: they show in the TOTAL column. Each store column's equity is what's left.
    const eqAccts = sortAccs(S.accounts.filter(a => a.type === 'equity')).map(a => ({ a, vs: idx.map(i => i === cols.length ? C.natural(a, d[a.id]) : 0) })).filter(x => nz(x.vs));
    const teq = tot(eqAccts);
    const plug = idx.map(i => i === cols.length ? 0 : ta[i] - tl[i] - ni[i]);
    const te = idx.map(i => teq[i] + ni[i] + plug[i]);
    const heads = cols.map(c => c.label).concat(pick === 'cols' ? ['TOTAL'] : []);
    const rows = [{ kind: 'head', label: 'ASSETS', lvl: 0 }].concat(as.map(x => ({ kind: 'acct', label: x.a.name, vs: x.vs, lvl: 1 })), [{ kind: 'grand', label: 'TOTAL ASSETS', vs: ta, lvl: 0 }, { kind: 'head', label: 'LIABILITIES & EQUITY', lvl: 0 }, { kind: 'head', label: 'Liabilities', lvl: 1 }],
      li.map(x => ({ kind: 'acct', label: x.a.name, vs: x.vs, lvl: 2 })), [{ kind: 'total', label: 'Total Liabilities', vs: tl, lvl: 1 }, { kind: 'head', label: 'Equity', lvl: 1 }],
      (pick === 'cols' ? eqAccts : []).map(x => ({ kind: 'acct', label: x.a.name, vs: x.vs, lvl: 2 })), [{ kind: 'acct', label: 'Store equity & transfers between stores', vs: plug, lvl: 2 }, { kind: 'acct', label: 'Net Income (retained earnings)', vs: ni, lvl: 2 }, { kind: 'total', label: 'Total Equity', vs: te, lvl: 1 }, { kind: 'grand', label: 'TOTAL LIABILITIES & EQUITY', vs: idx.map(i => tl[i] + te[i]), lvl: 0 }]);
    const when = 'As of ' + usDate(asOf > '9000' ? today() : asOf), sub = pick === 'cols' ? 'By store' : 'Store: ' + (cols[0] ? cols[0].label : '');
    lastReportCSV = [[S.company], ['Balance Sheet'], [when + ' · ' + sub], [''].concat(heads)].concat(rows.map(r => ['    '.repeat(r.lvl) + r.label].concat(r.vs ? r.vs.map(v => v.toFixed(2)) : [])));
    const row = r => `<tr class="pl-${r.kind}"><td style="padding-left:${10 + r.lvl * 18}px">${esc(r.label)}</td>${r.vs ? r.vs.map(v => `<td class="num"><span>${money(v).replace('$', '')}</span></td>`).join('') : heads.map(() => '<td class="num"></td>').join('')}</tr>`;
    return `<div class="panel report qb-report${N > 2 ? ' multi' : ''}"><div style="text-align:center"><div style="font-size:18px;font-weight:700">${esc(S.company)}</div><div style="font-size:17px;font-weight:700">Balance Sheet</div><div style="font-weight:600">${esc(when)}</div><div class="muted">${esc(sub)}</div></div>
      <div class="table-wrap"><table class="qb-table"><thead><tr><th></th>${heads.map(h => `<th class="num">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>
      <p class="small muted" style="margin:10px 0 0">Bank, card and loan accounts count for the store set on them in Chart of Accounts › Rename; the rest are company-wide. Owner's equity and draws are company-wide and show in TOTAL. A store's "Store equity &amp; transfers between stores" is what's left: money put in or taken out of that store, and money moved between stores.</p></div>`;
  }
  function spendReport(from, to, label) {
    const p = plData(from, to, accountingRows(viewState.reports.store));
    const list = p.exp.filter(x => x.v > 0).sort((a, b) => b.v - a.v);
    const max = list.length ? list[0].v : 1, tot = list.reduce((s, x) => s + x.v, 0);
    lastReportCSV = [['Spending by Category', label], ['Category', 'Amount', 'Share']].concat(list.map(x => [x.a.name, x.v.toFixed(2), (x.v / tot * 100).toFixed(1) + '%']));
    return `<div class="panel" style="max-width:760px"><h2>Spending by category · ${esc(label)}</h2><p class="muted small" style="margin-top:-6px">Total ${money(tot)}</p>
      ${list.map(x => `<div class="hbar"><button class="link" style="color:inherit;text-decoration:none;text-align:left" data-act="drill" data-acct="${x.a.id}">${esc(x.a.name)}</button><span class="num">${money(x.v)} <span class="muted small">${(x.v / tot * 100).toFixed(0)}%</span></span><div class="track"><div class="fill" style="width:${(x.v / max * 100).toFixed(1)}%"></div></div></div>`).join('') || '<p class="muted">No spending in this period.</p>'}</div>`;
  }
  const debitCredit = value => [Math.max(0, value), Math.max(0, -value)];
  const amountCell = value => `<td class="num">${value ? money(value) : '—'}</td>`;
  const ledgerBalance = value => value ? money(Math.abs(value)) + (value > 0 ? ' Dr' : ' Cr') : money(0);
  const reportStore = pick => hasStores() && pick !== 'all' && pick !== 'cols' ? (pick ? storeName(pick) : 'No store') : 'All stores';

  function accountPostings(accountId, pick) {
    return accountingRows(pick).flatMap(t => {
      if (t.lines) return t.lines.filter(line => line.accountId === accountId).map(line => ({
        t: { date: t.date, seq: t.seq, payee: t.memo }, amount: line.cents / 100, other: 'Journal entry', journalId: t.id,
      }));
      if (t.accountId === t.categoryId || (t.accountId !== accountId && t.categoryId !== accountId)) return [];
      const isAccount = t.accountId === accountId;
      return [{ t, amount: isAccount ? t.amount : -t.amount, other: acc(isAccount ? t.categoryId : t.accountId)?.name || 'Missing account' }];
    });
  }
  const postingDescription = ({ t, journalId }) => journalId
    ? `<button type="button" class="link" data-act="journalOpen" data-record="${esc(journalId)}">${esc(t.payee)}</button>`
    : esc(t.payee) + (t.memo ? `<div class="memo">${esc(t.memo)}</div>` : '');

  function trialBalanceReport(asOf, pick) {
    const totals = C.debits(accountingRows(pick), { to: asOf });
    const known = new Map(S.accounts.map(a => [a.id, a]));
    const rows = Object.entries(totals).map(([id, amount]) => {
      const a = known.get(id);
      const [debit, credit] = debitCredit(r2(amount));
      return { id: a?.id, name: a?.name || 'Missing account (' + id + ')', type: TYPE_LABEL[a?.type] || 'Unknown', debit, credit };
    }).filter(row => row.debit || row.credit).sort((a, b) => a.name.localeCompare(b.name));
    const debits = r2(rows.reduce((sum, row) => sum + row.debit, 0));
    const credits = r2(rows.reduce((sum, row) => sum + row.credit, 0));
    const label = 'As of ' + usDate(asOf) + ' · ' + reportStore(pick);
    lastReportCSV = [[S.company], ['Trial Balance', label], ['Account', 'Type', 'Debit', 'Credit'],
      ...rows.map(row => [row.name, row.type, row.debit, row.credit]), ['Total', '', debits, credits]];
    return `<section class="panel"><h2>Trial Balance</h2><p class="sub">${esc(label)}</p>
      ${debits !== credits ? '<p class="notice">Debits and credits are out of balance.</p>' : ''}
      <div class="table-wrap"><table><thead><tr><th>Account</th><th>Type</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${r.id ? `<button type="button" class="link" data-act="openLedger" data-acct="${esc(r.id)}">${esc(r.name)}</button>` : esc(r.name)}</td><td>${esc(r.type)}</td>${amountCell(r.debit)}${amountCell(r.credit)}</tr>`).join('') || '<tr><td colspan="4" class="empty">No posted balances as of this date.</td></tr>'}
      </tbody><tfoot><tr><th scope="row" colspan="2">Total</th>${amountCell(debits)}${amountCell(credits)}</tr></tfoot></table></div></section>`;
  }

  function generalLedgerReport(from, to, label, pick) {
    const st = viewState.reports;
    const accounts = sortAccs(S.accounts);
    const account = acc(st.ledgerAcct) || S.accounts.find(a => a.detail === 'bank' && !a.archived) || accounts[0];
    lastReportCSV = [[S.company], ['General Ledger', label, reportStore(pick)]];
    if (!account) return '<div class="panel empty">Add an account to see its ledger.</div>';
    st.ledgerAcct = account.id;
    const entries = accountPostings(account.id, pick);
    const opening = from ? r2(entries.filter(({ t }) => t.date < from && (!to || t.date <= to)).reduce((sum, row) => sum + row.amount, 0)) : 0;
    let balance = opening;
    const rows = entries.filter(({ t }) => (!from || t.date >= from) && (!to || t.date <= to))
      .sort((a, b) => a.t.date.localeCompare(b.t.date) || (a.t.seq || 0) - (b.t.seq || 0)).map(row => {
        const [debit, credit] = debitCredit(r2(row.amount));
        balance = r2(balance + debit - credit);
        return { ...row, debit, credit, balance };
      });
    lastReportCSV = [...lastReportCSV, [account.name], ['Date', 'Payee', 'Memo', 'Other account', 'Debit', 'Credit', 'Balance (debit positive)'],
      ['', 'Opening balance', '', '', '', '', opening],
      ...rows.map(r => [r.t.date, r.t.payee, r.t.memo || '', r.other, r.debit, r.credit, r.balance]),
      ['', 'Closing balance', '', '', '', '', balance]];
    return `<section class="panel"><div class="report-heading"><div><h2>General Ledger</h2><p class="sub">${esc(label)} · ${esc(reportStore(pick))}</p></div>
      <label class="field">Account<select id="ledgerAcct" data-change="ledgerAcct">${accounts.map(a =>
        `<option value="${esc(a.id)}"${a.id === account.id ? ' selected' : ''}>${esc(a.name)}${a.archived ? ' (archived)' : ''}</option>`).join('')}</select></label></div>
      <div class="table-wrap"><table><thead><tr><th>Date</th><th>Payee</th><th>Other account</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead><tbody>
      <tr><td></td><td colspan="4">Opening balance</td><td class="num">${ledgerBalance(opening)}</td></tr>
      ${rows.map(r => `<tr><td>${usDate(r.t.date)}</td><td>${postingDescription(r)}</td><td>${esc(r.other)}</td>${amountCell(r.debit)}${amountCell(r.credit)}<td class="num">${ledgerBalance(r.balance)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No activity in this period.</td></tr>'}
      </tbody><tfoot><tr><th scope="row" colspan="5">Closing balance</th><td class="num">${ledgerBalance(balance)}</td></tr></tfoot></table></div></section>`;
  }

  function detailReport(from, to, label) {
    const st = viewState.reports;
    if (!acc(st.detailAcct)) st.detailAcct = (S.accounts.find(a => a.type === 'expense') || S.accounts[0]).id;
    const a = acc(st.detailAcct);
    const rows = accountPostings(a.id, viewState.reports.store).filter(({ t }) => (!from || t.date >= from) && (!to || t.date <= to)).sort((x, y) => x.t.date.localeCompare(y.t.date));
    let run = 0;
    const lines = rows.map(row => { const v = C.natural(a, row.amount); run += v; return { ...row, v, run: r2(run) }; });
    lastReportCSV = [['Account Detail', a.name, label], ['Date', 'Payee', 'Memo', 'Split', 'Amount', 'Running total']].concat(lines.map(l => [l.t.date, l.t.payee, l.t.memo || '', l.other, l.v.toFixed(2), l.run.toFixed(2)]));
    return `<div class="toolbar"><label class="small muted" style="display:flex;gap:6px;align-items:center">Account <select id="rAcct" data-change="rAcct">${['expense', 'income', 'liability', 'asset', 'equity'].map(ty => `<optgroup label="${TYPE_LABEL[ty]}">${sortAccs(S.accounts.filter(x => x.type === ty)).map(x => `<option value="${x.id}"${x.id === a.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`).join('')}</select></label></div>
      <div class="panel" style="padding:0"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Payee</th><th>Split</th><th class="num">Amount</th><th class="num">Running total</th></tr></thead><tbody>
      ${lines.map(l => `<tr><td class="num small">${usDate(l.t.date)}</td><td>${postingDescription(l)}</td><td class="small">${esc(l.other)}</td><td class="num ${l.v < 0 ? 'neg' : ''}">${money(l.v)}</td><td class="num">${money(l.run)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No activity in this period.</td></tr>'}
      </tbody>${lines.length ? `<tfoot><tr><td colspan="3"><b>Total ${esc(a.name)}</b></td><td class="num"><b>${money(run)}</b></td><td></td></tr></tfoot>` : ''}</table></div></div>`;
  }

  // ======================= SETTINGS =======================
  views.settings = () => `<div class="page-head"><div><h1>Company &amp; Backup</h1><p class="sub">${CO ? 'Each company has its own books ' + WHERE + '. Pick or add a company at the top left. ' : 'Your books live on this PC only. '}Save a backup file regularly and keep a copy somewhere safe, like OneDrive or a USB drive.</p></div></div>
    <div class="grid two">
      <div class="panel"><h2>Company</h2><div class="grid" style="gap:12px">
        <label class="field">Company name<input type="text" id="sCo" value="${esc(S.company)}"></label>
        <label class="field">Appearance<select id="sTheme" data-change="sTheme"><option value="system"${S.theme === 'system' ? ' selected' : ''}>Match Windows</option><option value="light"${S.theme === 'light' ? ' selected' : ''}>Light</option><option value="dark"${S.theme === 'dark' ? ' selected' : ''}>Dark</option></select></label>
        <label class="small" style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" class="check" id="sSmart" data-change="sSmart"${S.smartCats !== false ? ' checked' : ''}> Categorize known merchants automatically (${M.size} businesses built in)</label>
        <div><button class="btn primary" data-act="saveCo">Save</button></div></div>
        <hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
        <h2>Stores</h2><p class="muted small" style="margin-top:0">For one company with several stores (like QuickBooks Locations). Each store gets its own Profit &amp; Loss and Balance Sheet column, and the books stay one company. Set each store's bank and card accounts under Chart of Accounts › Rename.</p>
        ${stores().length ? `<div class="table-wrap"><table><tbody>${stores().map(x => `<tr data-store="${x.id}"><td>${esc(x.name)}</td><td class="small muted">${S.accounts.filter(a => a.store === x.id).length} account${S.accounts.filter(a => a.store === x.id).length === 1 ? '' : 's'}</td><td style="text-align:right;white-space:nowrap"><button class="btn sm" data-act="renStore">Rename</button> <button class="btn sm danger" data-act="delStore">Remove</button></td></tr>`).join('')}</tbody></table></div>` : ''}
        <div class="toolbar" style="margin-top:8px"><input type="text" id="newStore" placeholder="Store name, e.g. Store 1 – Main St" maxlength="60" style="flex:1;min-width:180px"><button class="btn" data-act="addStore">Add store</button></div></div>
      <div class="panel"><h2>Backup &amp; restore</h2>
        <p class="muted small" style="margin-top:0">${S.txns.length} transactions · ${S.accounts.length} accounts · ${S.rules.length} rules</p>
        ${FILE ? `<p class="small" style="margin-top:0">Saved automatically to <code style="font-family:var(--f-num);font-size:12px;word-break:break-all">${esc(FILE.path())}</code>${SERVER ? '' : ' <button class="link" data-act="revealBooks">Open folder</button>'}</p>` : ''}
        <div class="toolbar"><button class="btn primary" data-act="backup">Save backup file…</button>
          <label class="btn" for="restoreIn">Restore from backup…</label><input type="file" id="restoreIn" accept=".json,.ldbackup" hidden></div>
        <div class="toolbar"><button class="btn" data-act="exportAll">Export all transactions (CSV)</button></div>
        <div class="toolbar"><button class="btn" data-act="goto" data-v="qb">Restore from QuickBooks…</button></div>
        <hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
        <h2>Start over</h2><p class="muted small" style="margin-top:0">Erases every account, transaction and rule${CO ? ' in ' + esc(S.company) + '. Other companies are not touched.' : ' on this PC.'}</p>
        <button class="btn danger" data-act="wipe">Erase all data…</button></div>
    </div>`;
  afterRender.settings = () => {
    $('#restoreIn').addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      e.target.value = '';   // the same file can be chosen again
      try {
        const photos = window.ledgerPhotos && window.ledgerPhotos.hasPhotos && await window.ledgerPhotos.hasPhotos(f) ? await window.ledgerPhotos.readBackup(f) : null;
        const data = photos ? photos.data : JSON.parse(await f.text());
        if (!data || !Array.isArray(data.accounts) || !Array.isArray(data.txns)) throw new Error('bad');
        if (!(await confirmBox('Replace your books with this backup?', (data.company && data.company !== S.company ? 'Careful: this backup is for ' + data.company + ', but you are in ' + S.company + '. ' : '') + 'Everything in ' + S.company + ' will be replaced by ' + f.name + ' (' + data.txns.length + ' transactions).', 'Restore'))) return;
        if (photos) {
          try { await photos.send(); }
          catch (err) { toast(err.cancelled ? 'Restore cancelled. Your books were not changed.' : 'Not restored, your books were not changed: ' + err.message); return; }
        }
        const keepName = S.company, trash = S.photoTrash; S = data; S.company = keepName; if (trash) S.photoTrash = trash; migrate(); save(); render(); toast('Backup restored');
      } catch (err) { toast('That file is not a Ledger Desk backup.'); }
    });
  };

  // ---------------- sample data ----------------
  function loadSample() {
    const card = { id: uid(), name: 'Sample Visa •4821', type: 'liability', detail: 'credit', sys: '', sample: true };
    S.accounts.push(card);
    const byName = n => S.accounts.find(a => a.name === n).id;
    const sampleRules = [['ADOBE', 'Software & Subscriptions', 'Adobe'], ['GOOGLE', 'Software & Subscriptions', 'Google Workspace'], ['SHELL', 'Auto & Fuel', 'Shell'], ['UBER', 'Travel', 'Uber'], ['USPS', 'Shipping & Postage', 'USPS'], ['VERIZON', 'Phone & Internet', 'Verizon']];
    sampleRules.forEach(([m, c, r]) => S.rules.push({ id: uid(), match: m, sign: 'out', categoryId: byName(c), rename: r, sample: true }));
    const pool = [['ADOBE *CREATIVE CLD', 59.99, 3], ['GOOGLE *GSUITE', 14.40, 1], ['SHELL OIL 57442', 48.2, 6], ['SHELL OIL 57442', 52.75, 19], ['UBER *TRIP', 23.18, 11], ['USPS PO 1734520', 18.6, 8], ['VERIZON WRLS', 87.3, 15], ['STAPLES 00123', 64.12, 9], ['PANERA BREAD #601', 21.44, 12], ['AMAZON MKTPL*2K4', 112.9, 17], ['FACEBK *ADS', 150, 22], ['DELTA AIR 0062', 342.5, 24], ['STARBUCKS #2210', 9.85, 5], ['ANNUAL MEMBERSHIP FEE', 95, 2]];
    const d = new Date(), seq = Date.now();
    let k = 0; const memo = memorized();
    for (let mo = 2; mo >= 0; mo--) {
      pool.forEach(([payee, amt, day], i) => {
        if (payee === 'ANNUAL MEMBERSHIP FEE' && mo !== 2) return;
        if (payee.startsWith('DELTA') && mo === 1) return;
        const dt = new Date(d.getFullYear(), d.getMonth() - mo, day);
        if (dt > d) return;
        const t = { id: uid(), seq: seq + k++, date: iso(dt), payee, memo: '', amount: -r2(amt * (1 + ((i + mo) % 3) * 0.07)), accountId: card.id, categoryId: '', source: 'sample', sample: true };
        autoCategorize(t, memo);
        if (/STAPLES/.test(payee)) t.categoryId = byName('Office Supplies');
        if (/PANERA|STARBUCKS/.test(payee) && mo === 2) t.categoryId = byName('Dining & Meals');
        if (/FACEBK/.test(payee) && mo > 0) t.categoryId = byName('Advertising & Marketing');
        if (/MEMBERSHIP/.test(payee)) t.categoryId = byName('Bank & Card Fees');
        S.txns.push(t);
      });
      const pd = new Date(d.getFullYear(), d.getMonth() - mo, 26);
      if (pd <= d) S.txns.push({ id: uid(), seq: seq + k++, date: iso(pd), payee: 'PAYMENT THANK YOU', memo: '', amount: 900, accountId: card.id, categoryId: byName('Business Checking'), source: 'sample', sample: true });
      const sd = new Date(d.getFullYear(), d.getMonth() - mo, 4);
      if (sd <= d) {
        S.txns.push({ id: uid(), seq: seq + k++, date: iso(sd), payee: 'MOBILE DEPOSIT', memo: '', amount: 2400, accountId: byName('Business Checking'), categoryId: depAcc().id, source: 'sample', sample: true });
        S.txns.push({ id: uid(), seq: seq + k++, date: iso(sd), payee: 'Rivera Design', memo: 'Invoice payment', amount: 2400, accountId: depAcc().id, categoryId: byName('Sales'), source: 'income', sample: true });
      }
    }
    const ob = new Date(d.getFullYear(), d.getMonth() - 2, 1);
    S.txns.push({ id: uid(), seq: 0, date: iso(ob), payee: 'Opening balance', memo: '', amount: 3500, accountId: byName('Business Checking'), categoryId: sysAcc('obe').id, source: 'sample', sample: true });
    save(); render(); toast('Sample data loaded');
  }
  function clearSample() {
    const ids = new Set(S.accounts.filter(a => a.sample).map(a => a.id));
    S.txns = S.txns.filter(t => !t.sample && !ids.has(t.accountId));
    S.rules = S.rules.filter(r => !r.sample);
    S.accounts = S.accounts.filter(a => !a.sample || journalUses(a.id));
    save(); render(); toast('Sample data removed');
  }

  // ======================= event wiring =======================
  const acts = {
    goto: b => go(b.dataset.v),
    newTxn: () => txnModal(null),
    loadSample, clearSample,
    reviewUncat: () => { Object.assign(viewState.register, { uncat: true, acct: 'all', q: '', range: 'all', from: '', to: '' }); go('register'); },
    edit: b => txnModal(S.txns.find(t => t.id === b.closest('tr').dataset.id)),
    mkRule: b => { const t = S.txns.find(x => x.id === b.closest('tr').dataset.id); ruleModal({ match: suggestMatch(t.payee), categoryId: isUncat(t) ? '' : t.categoryId, sign: t.amount < 0 ? 'out' : 'in' }); },
    sel: b => { const id = b.closest('tr').dataset.id, s = viewState.register.sel; b.checked ? s.add(id) : s.delete(id); render(); },
    selAll: b => { const s = viewState.register.sel; const rows = registerRows().reverse().slice(0, viewState.register.limit); if (b.checked) rows.forEach(t => s.add(t.id)); else s.clear(); render(); },
    clearSel: () => { viewState.register.sel.clear(); render(); },
    selGroup: b => { const ids = b.closest('tr').dataset.ids.split(','), s = viewState.register.sel; ids.forEach(id => b.checked ? s.add(id) : s.delete(id)); render(); },
    groupPayees: () => { const st = viewState.register; if (st.uncat && st.group !== false) { st.uncat = false; } else { st.uncat = true; st.group = true; } st.sel.clear(); render(); },
    toggleGroup: b => { const st = viewState.register, o = st.openGroups || (st.openGroups = new Set()), k = b.closest('tr').dataset.gk; o.has(k) ? o.delete(k) : o.add(k); render(); },
    groupIgnore: b => { const ids = b.closest('tr').dataset.ids.split(','); ignoreTxns(ids, true); },
    bulkStore: () => {
      const v = $('#bulkStore').value; let n = 0;
      S.txns.forEach(t => { if (!viewState.register.sel.has(t.id)) return; if (v) t.store = v; else delete t.store; n++; });
      viewState.register.sel.clear(); save(); render(); toast(n + ' transaction' + (n === 1 ? '' : 's') + ' set to ' + (v ? storeName(v) : "the account's store"));
    },
    addStore: () => {
      const inp = $('#newStore'), name = (inp.value || '').trim().slice(0, 60);
      if (!name) { toast('Type the store name'); inp.focus(); return; }
      if (stores().some(x => x.name.toLowerCase() === name.toLowerCase())) { toast(name + ' is already a store'); return; }
      S.stores = stores().concat([{ id: 'st' + uid(), name }]); save(); render(); toast(name + ' added. Now set its bank and card accounts under Chart of Accounts › Rename.');
    },
    renStore: b => {
      const x = storeById(b.closest('tr').dataset.store); if (!x) return;
      modal(`<h2>Rename store</h2><label class="field">Store name<input type="text" id="sName" value="${esc(x.name)}" maxlength="60"></label><div class="actions"><button class="btn" id="sCancel">Cancel</button><button class="btn primary" id="sSave">Save</button></div>`, card => {
        card.querySelector('#sCancel').onclick = closeModal;
        card.querySelector('#sSave').onclick = () => { const n = card.querySelector('#sName').value.trim(); if (!n) return; if (stores().some(y => y !== x && y.name.toLowerCase() === n.toLowerCase())) { toast(n + ' is already a store'); return; } x.name = n; save(); closeModal(); render(); toast('Store renamed'); };
      });
    },
    delStore: async b => {
      const x = storeById(b.closest('tr').dataset.store); if (!x) return;
      const nA = S.accounts.filter(a => a.store === x.id).length, nT = S.txns.filter(t => t.store === x.id).length;
      if (!(await confirmBox('Remove ' + x.name + '?', 'Nothing is deleted from the books. ' + (nA ? nA + ' account' + (nA === 1 ? '' : 's') + ' will no longer belong to a store' : 'No accounts use it') + (nT ? ', and ' + nT + ' transaction' + (nT === 1 ? '' : 's') + ' set to it go back to their account\'s store' : '') + '.', 'Remove store', true))) return;
      S.accounts.forEach(a => { if (a.store === x.id) delete a.store; });
      S.txns.forEach(t => { if (t.store === x.id) delete t.store; });
      S.rules.forEach(r => { if (r.store === x.id) delete r.store; });
      S.stores = stores().filter(y => y !== x);
      if (viewState.reports.store === x.id) viewState.reports.store = 'all';
      if (viewState.register.store === x.id) viewState.register.store = 'all';
      save(); render(); toast(x.name + ' removed');
    },
    bulkCat: () => {
      const c = $('#bulkCat').value; let n = 0;
      if (!acc(c)) { toast('Pick a category first'); return; }
      let skipped = 0;
      S.txns.forEach(t => { if (!viewState.register.sel.has(t.id) || t.source === 'income') return; if (allowedCat(t, c)) { t.categoryId = c; delete t.why; n++; } else skipped++; });
      const ids = Array.from(viewState.register.sel);
      viewState.register.sel.clear(); save(); render(); toast(n + ' transaction' + (n === 1 ? '' : 's') + ' categorized' + (skipped ? ' · ' + skipped + ' bank deposit' + (skipped === 1 ? '' : 's') + ' skipped (deposits can\'t be income)' : ''));
      if (learnt(ids.filter(id => (S.txns.find(t => t.id === id) || {}).categoryId === c))) render();
    },
    bulkDel: () => { const ids = Array.from(viewState.register.sel); deleteTxns(ids); },
    bulkIgnore: () => { const ids = Array.from(viewState.register.sel); viewState.register.sel.clear(); ignoreTxns(ids, true); },
    bulkRestore: () => { const ids = Array.from(viewState.register.sel); viewState.register.sel.clear(); ignoreTxns(ids, false); },
    delOne: b => deleteTxns([b.closest('tr').dataset.id]),
    ignoreOne: b => ignoreTxns([b.closest('tr').dataset.id], true),
    restoreOne: b => ignoreTxns([b.closest('tr').dataset.id], false),
    newIncome: () => incomeModal(null),
    revealBooks: () => FILE && FILE.reveal(),
    unmatchOne: b => unmatch(b.closest('tr').dataset.id),
    autoAll: () => {
      const m = matchTransfers(), n = smartCategorizeExisting();
      save(); render();
      const left = live().filter(isUncat).length;
      toast((n || m) ? [n ? n + ' categorized' : '', m ? m + ' transfer' + (m === 1 ? '' : 's') + ' matched' : ''].filter(Boolean).join(' · ') + (left ? ' · ' + left + ' still need you' : '') : 'Nothing new to categorize. ' + left + ' still need a category.');
    },
    openClearing: () => { Object.assign(viewState.register, { acct: depAcc().id, uncat: false, q: '', range: 'all', from: '', to: '' }); go('register'); },
    more: () => { viewState.register.limit += 500; render(); },
    exportRegister: () => {
      const rows = registerRows();
      downloadFile('transactions-' + today() + '.csv', toCSV([['Date', 'Account', 'Payee', 'Memo', 'Category', 'Amount']].concat(rows.map(t => [t.date, (acc(t.accountId) || {}).name, t.payee, t.memo || '', catLabel(t), t.amount.toFixed(2)]))), 'text/csv');
    },
    doImport: b => {
      const s = viewState.import.pending.find(x => x.key === b.closest('.stmt').dataset.key);
      if (s.otherCo) return;
      if (s.loan) return;
      if (s.source === 'csv' && (!s.target || s.csv.err)) { toast('Choose the account first.'); return; }
      if (s.scan) {
        if (s.txns.some(t => !t.date || !t.amount)) { toast('Some rows have no date or no amount. Fix them or remove them (✕) first.'); return; }
        if (s.scan.v.needsConfirm && !s.scan.confirmed) { toast('This statement does not balance. Tick the box to confirm before importing.'); return; }
        s.txns.forEach((t, i) => { t.fitid = pdfFitid(t, i); if (!t.payee) t.payee = 'Statement line'; });
      }
      const box = b.closest('.stmt'), bal = box.querySelector('[data-input=impBal]');
      if (bal) s.balInput = parseFloat(bal.value);
      const { n, auto, target, matched } = doImport(s);
      viewState.import.pending = viewState.import.pending.filter(x => x !== s);
      if (!viewState.import.pending.length) viewState.import.pending = null;
      toast('Imported ' + n + ' into ' + target.name + (auto ? ' · ' + auto + ' categorized automatically' : '') + (matched ? ' · ' + matched + ' transfer' + (matched === 1 ? '' : 's') + ' matched' : ''));
      const hasChecks = s.source === 'pdf' && !s.scan && s.file && s.txns.some(x => x.checkNum && !x._dup);
      if (hasChecks && !viewState.import.pending && window.LedgerAfterPdfImport) {
        window.LedgerAfterPdfImport(s.file).then(ok => { if (!ok) toast('The checks are in as "CHECK 1234". To read who each was paid to from the check pictures, upload this PDF again while the AI computer is on: nothing will be doubled.'); });
      }
      if (!viewState.import.pending) { Object.assign(viewState.register, { acct: target.id, uncat: false, q: '', range: 'all', from: '', to: '' }); go('register'); }
      else render();
    },
    csvSwap: b => { const s = viewState.import.pending.find(x => x.key === b.closest('.stmt').dataset.key); s.csv.swap = !s.csv.swap; csvRebuild(s); render(); },
    loanEnter: b => { const s = viewState.import.pending.find(x => x.key === b.closest('.stmt').dataset.key); if (s) loanEnter(s); },
    loanUndo: b => { const s = viewState.import.pending.find(x => x.key === b.closest('.stmt').dataset.key); if (s) loanUndo(s); },
    loanOpenAcct: b => { const s = viewState.import.pending.find(x => x.key === b.closest('.stmt').dataset.key), id = s && s.loanUi.done && s.loanUi.done.accountId; if (!id) return; Object.assign(viewState.register, { acct: id, uncat: false, q: '', range: 'all', from: '', to: '', limit: 300 }); viewState.register.sel = new Set(); go('register'); },
    csvLoanClose: b => { const key = b.closest('.stmt').dataset.key, left = viewState.import.pending.filter(x => x.key !== key); viewState.import.pending = left.length ? left : null; render(); },
    csvCols: b => { const s = viewState.import.pending.find(x => x.key === b.closest('.stmt').dataset.key); s.csv.open = !s.csv.open; render(); },
    cancelImport: () => { viewState.import.pending = null; render(); },
    scanCancel: () => { if (viewState.import.scan) { viewState.import.scan.cancel = true; render(); } },
    scanRetry: b => { const w = viewState.import.waiting, i = w.findIndex(x => x.id === b.closest('[data-wid]').dataset.wid); if (i < 0) return; const x = w.splice(i, 1)[0]; readFiles([x.file]); },
    scanDrop: b => { const w = viewState.import.waiting, i = w.findIndex(x => x.id === b.closest('[data-wid]').dataset.wid); if (i >= 0) w.splice(i, 1); render(); },
    scanFix: b => { const s = viewState.import.pending.find(x => x.key === b.closest('.stmt').dataset.key), t = s.txns[+b.closest('tr').dataset.ri]; t.amount = Number(b.dataset.v); t._fixed = true; scanRevalidate(s); render(); },
    scanDel: b => { const s = viewState.import.pending.find(x => x.key === b.closest('.stmt').dataset.key); s.txns.splice(+b.closest('tr').dataset.ri, 1); scanRevalidate(s); render(); },
    scanAdd: b => { const s = viewState.import.pending.find(x => x.key === b.closest('.stmt').dataset.key); s.txns.push({ date: s.scan.meta.periodEnd || s.ledgerDate || today(), payee: '', memo: '', amount: 0, fitid: '', checkNum: '', _fixed: true }); scanRevalidate(s); render(); },
    newAcct: () => acctModal(null),
    renameAcct: b => acctModal(acc(b.closest('tr').dataset.acct)),
    openAcct: b => { Object.assign(viewState.register, { acct: b.closest('tr').dataset.acct, uncat: false, q: '', range: 'all', from: '', to: '', limit: 300 }); viewState.register.sel = new Set(); go('register'); },
    openReg: b => { Object.assign(viewState.register, { acct: b.closest('tr').dataset.acct, uncat: false, q: '' }); go('register'); },
    openDetail: b => { Object.assign(viewState.reports, { tab: 'detail', detailAcct: b.closest('tr').dataset.acct }); go('reports'); },
    delAcct: async b => {
      const a = acc(b.closest('tr').dataset.acct);
      if (journalUses(a.id)) { toast(a.name + ' is used in a posted journal and cannot be deleted.'); return; }
      const n = S.txns.filter(t => t.accountId === a.id || t.categoryId === a.id).length;
      if (n && a.type !== 'income' && a.type !== 'expense') { toast(a.name + ' has ' + n + ' transactions. Delete them from its register first.'); return; }
      const msg = n ? n + ' transaction' + (n === 1 ? '' : 's') + ' in this category will move to Uncategorized.' : 'This account has no transactions.';
      if (!(await confirmBox('Delete ' + a.name + '?', msg, 'Delete', true))) return;
      if (journalUses(a.id)) { toast(a.name + ' is used in a posted journal and cannot be deleted.'); return; }
      S.txns.forEach(t => { if (t.categoryId === a.id) t.categoryId = defaultCat(t); });
      S.rules = S.rules.filter(r => r.categoryId !== a.id);
      S.accounts = S.accounts.filter(x => x.id !== a.id); save(); render(); toast('Account deleted');
    },
    newRule: () => ruleModal({}),
    editRule: b => ruleModal(Object.assign({}, S.rules.find(r => r.id === b.closest('tr').dataset.rule))),
    delRule: b => { S.rules = S.rules.filter(r => r.id !== b.closest('tr').dataset.rule); save(); render(); toast('Rule deleted'); },
    ruleUp: b => { const i = S.rules.findIndex(r => r.id === b.closest('tr').dataset.rule); if (i > 0) { [S.rules[i - 1], S.rules[i]] = [S.rules[i], S.rules[i - 1]]; save(); render(); } },
    runRules: () => { const n = applyRulesToUncat(); save(); render(); toast(n ? n + ' transaction' + (n === 1 ? '' : 's') + ' categorized' : 'No uncategorized transactions matched a rule'); },
    rTab: b => { viewState.reports.tab = b.dataset.tab; render(); },
    openLedger: b => { viewState.reports.tab = 'ledger'; viewState.reports.ledgerAcct = b.dataset.acct; render(); },
    journalLedger: b => go('reports', { tab: 'ledger', ledgerAcct: b.dataset.acct, store: 'all', range: 'all' }),
    drill: b => { Object.assign(viewState.reports, { tab: 'detail', detailAcct: b.dataset.acct }); render(); },
    exportXlsx: () => {
      if (!window.LedgerXLSX) { toast('Excel download is not available'); return; }
      const st = viewState.reports;
      if (st.tab === 'pl' && lastReportXLSX) { window.LedgerXLSX.download(lastReportXLSX.name, lastReportXLSX); return; }
      const rows = lastReportCSV.map((r, i) => r.map(c => { const n = typeof c === 'string' && /^-?\d+(\.\d+)?$/.test(c) ? Number(c) : c; return typeof n === 'number' ? { v: n, s: 'money' } : { v: c, s: i < 1 ? 'bold' : /^total|^net /i.test(String(r[0])) ? 'bold' : '' }; }));
      window.LedgerXLSX.download(S.company + ' ' + (REPORT_TABS.find(([key]) => key === st.tab)?.[1] || 'Report') + ' ' + today(), { sheet: 'Report', cols: [40, 18, 18, 18, 16, 16], rows });
    },
    exportReport: () => {
      const tab = viewState.reports.tab;
      const rows = tab === 'trial' || tab === 'ledger' ? lastReportCSV.map(row => row.map(value =>
        typeof value === 'string' && /^\s*[=+@-]/.test(value) ? "'" + value : value)) : lastReportCSV;
      downloadFile('report-' + tab + '-' + today() + '.csv', toCSV(rows), 'text/csv');
    },
    saveCo: () => { S.company = $('#sCo').value.trim() || 'My Company'; save(); render(); fillCompanies(); toast('Saved'); },
    backup: () => downloadFile('LedgerDesk-backup-' + String(S.company || 'books').replace(/[\\/:*?"<>|]/g, '').trim() + '-' + today() + '.json', JSON.stringify(S, null, 1), 'application/json'),
    wipe: async () => { if (await confirmBox('Erase all data for ' + S.company + '?', 'This removes every account, transaction and rule in ' + S.company + '. The automatic backups in History & backups stay until the company is deleted.', 'Erase everything', true)) { const keepName = S.company, old = S; S = freshBooks(); S.company = keepName; if (old.photoTrash) S.photoTrash = old.photoTrash; if (window.ledgerPhotos && window.ledgerPhotos.deleted) window.ledgerPhotos.deleted(old.txns.concat((old.business || {}).documents || [])); migrate(); save(); go('dashboard'); toast('All data erased'); } }
  };
  // ======================= RESTORE FROM QUICKBOOKS =======================
  // QuickBooks backup files (.QBB/.QBW) only open in QuickBooks, so the restore reads what QuickBooks exports:
  // the Chart of Accounts list and the Journal report (Excel, CSV or IIF).
  const QB = window.LedgerQB;
  viewState.qb = { parts: [], names: [], company: '', skipOpening: false, busy: false };
  function qbBuild() {
    const st = viewState.qb;
    return QB.build(st.parts, { uid, today: today(), company: st.company, theme: S.theme, skipOpening: st.skipOpening });
  }
  views.qb = () => {
    const st = viewState.qb;
    const hasAcc = st.parts.some(p => p.kind === 'accounts'), hasJ = st.parts.some(p => p.kind === 'journal');
    let preview = '';
    if (st.parts.length) {
      const { books, report } = qbBuild();
      const counts = {}; books.accounts.forEach(a => { counts[a.type] = (counts[a.type] || 0) + 1; });
      const cmp = report.compare.filter(c => c.account.type === 'asset' || c.account.type === 'liability');
      preview = `<div class="panel" style="margin-top:16px"><h2>Check before restoring</h2>
        <label class="field" style="max-width:420px">Company name<input type="text" id="qbCo" data-input="qbCo" value="${esc(books.company)}" maxlength="80"></label>
        <div class="grid kpis" style="margin-top:14px">
          <div class="panel kpi"><div class="lbl">Accounts</div><div class="val">${books.accounts.length}</div><div class="small muted">${['asset', 'liability', 'equity', 'income', 'expense'].map(k => counts[k] ? counts[k] + ' ' + TYPE_LABEL[k].toLowerCase() : '').filter(Boolean).join(' · ')}</div></div>
          <div class="panel kpi"><div class="lbl">Transactions</div><div class="val">${report.txns - report.adjustments.length}</div><div class="small muted">${report.from ? usDate(report.from) + ' – ' + usDate(report.to) : 'no Journal yet'}</div></div>
          <div class="panel kpi${report.unbalanced.length ? ' attn' : ''}"><div class="lbl">Skipped (didn't balance)</div><div class="val">${report.unbalanced.length}</div></div>
        </div>
        ${!hasJ ? '<div class="notice">No Journal report yet. Without it, only the accounts and their current balances are restored, with no transaction history.</div>' : ''}
        ${!hasAcc ? '<div class="notice">No Chart of Accounts list yet. Account types will be guessed from their names, and balances can\'t be checked against QuickBooks.</div>' : ''}
        ${report.guessed.length ? `<div class="notice">${report.guessed.length} account${report.guessed.length === 1 ? ' is' : 's are'} in the Journal but not in the Chart of Accounts, so the type was guessed: ${report.guessed.slice(0, 12).map(a => '<b>' + esc(a.name) + '</b> (' + TYPE_LABEL[a.type] + ')').join(', ')}${report.guessed.length > 12 ? '…' : ''}. You can fix them later in Chart of Accounts.</div>` : ''}
        ${report.unbalanced.length ? `<div class="notice">These QuickBooks entries didn't add up (debits ≠ credits) and will be skipped: ${report.unbalanced.slice(0, 8).map(g => esc((g.date ? usDate(g.date) + ' ' : '') + (g.type || '') + (g.num ? ' #' + g.num : '') + ' ' + money(g.off))).join(' · ')}${report.unbalanced.length > 8 ? '…' : ''}</div>` : ''}
        ${cmp.length ? `<h3 style="margin-top:16px">Bank, card and loan balances</h3>
        <div class="table-wrap"><table><thead><tr><th>Account</th><th class="num">QuickBooks</th><th class="num">From the Journal</th><th class="num">Starting balance added</th></tr></thead><tbody>
        ${cmp.map(c => `<tr><td>${esc(c.account.name)}</td><td class="num">${money(c.qb)}</td><td class="num">${money(c.restored)}</td><td class="num">${Math.abs(c.diff) < 0.005 ? '<span class="pos">matches</span>' : st.skipOpening ? '<span class="neg">' + money(c.diff) + ' off</span>' : money(c.diff)}</td></tr>`).join('')}
        </tbody></table></div>
        ${report.adjustments.length || (st.skipOpening && cmp.some(c => Math.abs(c.diff) >= 0.005)) ? `<label class="small" style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" class="check" data-change="qbOpen"${st.skipOpening ? '' : ' checked'}> Add starting balances so every balance matches QuickBooks (dated ${usDate(report.adjustments[0] ? report.adjustments[0].date : report.from)}). Needed when the Journal doesn't cover all dates.</label>` : ''}` : ''}
        <div class="toolbar" style="margin-top:16px;margin-bottom:0"><button class="btn primary" data-act="qbRestore">${CO ? 'Create this company' : 'Replace my books with this'}</button><button class="btn" data-act="qbClear">Start over</button></div>
      </div>`;
    }
    return `<div class="page-head"><div><h1>Restore from QuickBooks</h1><p class="sub">Bring a company over from QuickBooks Desktop or QuickBooks Online.${CO ? ' It becomes a new company here; your other companies are not touched.' : ''}</p></div></div>
    <div class="notice">QuickBooks backup files (<b>.QBB</b>, <b>.QBW</b>) can only be opened by QuickBooks. Export these two reports from QuickBooks instead. Together they hold every account and every transaction.</div>
    <div class="grid two">
      <div class="panel"><h2>QuickBooks Desktop</h2><ol class="steps">
        <li><b>Chart of Accounts:</b> Reports › List › <b>Account Listing</b>. Click <b>Excel › Create New Worksheet</b>, choose <b>Create new workbook</b> (or a .csv file) and save.</li>
        <li><b>Journal:</b> Reports › Accountant &amp; Taxes › <b>Journal</b>. Set Dates to <b>All</b>. Click <b>Excel › Create New Worksheet</b> and save.</li></ol></div>
      <div class="panel"><h2>QuickBooks Online</h2><ol class="steps">
        <li><b>Chart of Accounts:</b> Reports › search <b>Account List</b> › open it › Export icon › <b>Export to Excel</b>.</li>
        <li><b>Journal:</b> Reports › search <b>Journal</b> › Report period <b>All Dates</b> › Run report › Export icon › <b>Export to Excel</b>.</li></ol></div>
    </div>
    <div class="drop" id="qbDrop" style="margin-top:16px"><strong>Drop both files here</strong><span class="muted">Excel (.xlsx), CSV or IIF</span>
      <div style="margin-top:10px"><label class="btn primary" for="qbIn" style="display:inline-block">Choose files…</label><input type="file" id="qbIn" accept=".xlsx,.csv,.iif,.txt,.xls,.qbb,.qbw" multiple hidden></div>
      ${st.names.length ? `<p class="small" style="margin-top:12px">Loaded: ${st.names.map(n => '<b>' + esc(n.file) + '</b> (' + esc(n.what) + ')').join(' · ')}</p>` : '<p class="small muted" style="margin-top:12px">Nothing is changed until you click the restore button.</p>'}</div>
    ${preview}`;
  };
  afterRender.qb = () => {
    const drop = $('#qbDrop'), inp = $('#qbIn');
    if (inp) inp.addEventListener('change', () => qbRead(inp.files));
    if (drop) {
      ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); }));
      ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
      drop.addEventListener('drop', e => { e.stopPropagation(); qbRead(e.dataTransfer.files); });
    }
  };
  async function qbRead(files) {
    const st = viewState.qb, errors = [];
    for (const f of Array.from(files)) {
      try {
        const parts = await QB.readExport(f.name, await f.arrayBuffer());
        parts.forEach(p => {
          // a newer file of the same kind replaces the older one
          st.parts = st.parts.filter(x => x.kind !== p.kind); st.names = st.names.filter(x => x.kind !== p.kind);
          st.parts.push(p);
          st.names.push({ kind: p.kind, file: f.name, what: p.kind === 'accounts' ? 'Chart of Accounts, ' + p.accounts.length + ' accounts' : 'Journal, ' + p.groups.length + ' transactions' });
        });
      } catch (e) { errors.push(f.name + ': ' + e.message); }
    }
    if (errors.length) toast(errors.join(' · '));
    render();
  }
  acts.qbClear = () => { Object.assign(viewState.qb, { parts: [], names: [], company: '', skipOpening: false }); render(); };
  acts.qbRestore = async () => {
    const st = viewState.qb;
    const co = $('#qbCo'); if (co) st.company = co.value.trim();
    const { books, report } = qbBuild();
    if (!books.company.trim()) { toast('Type the company name'); return; }
    if (CO) {
      if (CO.list().list.some(c => c.name.toLowerCase() === books.company.toLowerCase())) { toast(books.company + ' already exists here. Change the company name above.'); return; }
      const file = CO.create(books.company, JSON.stringify(books, null, 1));
      if (!file) { toast('Could not create the company file'); return; }
      save(); CO.switchTo(file);
      return;
    }
    if (!(await confirmBox('Replace your books?', 'Everything in ' + S.company + ' will be replaced by ' + books.company + ' from QuickBooks (' + report.accounts + ' accounts, ' + report.txns + ' entries). Save a backup first if you need it.', 'Restore'))) return;
    S = books; migrate(); save(); acts.qbClear(); go('dashboard'); toast('Restored ' + books.company + ' from QuickBooks');
  };

  acts.exportAll = () => downloadFile('all-transactions-' + today() + '.csv', toCSV([['Date', 'Account', 'Payee', 'Memo', 'Category', 'Amount']].concat(live().sort((a, b) => a.date.localeCompare(b.date)).map(t => [t.date, (acc(t.accountId) || {}).name, t.payee, t.memo || '', catLabel(t), t.amount.toFixed(2)]))), 'text/csv');

  main.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
    if (b.tagName === 'INPUT' && b.type === 'checkbox') return; // handled on change
    const f = acts[b.dataset.act]; if (f) f(b, e);
  });
  // Chart of Accounts: double-click a row to see its transactions
  main.addEventListener('dblclick', e => {
    const tr = e.target.closest('tr.acct-row'); if (!tr || e.target.closest('button,select,input')) return;
    acts.openAcct(tr.querySelector('[data-act=openAcct]') || tr.firstElementChild);
  });
  main.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.act && el.type === 'checkbox') { acts[el.dataset.act](el); return; }
    const k = el.dataset.change; if (!k) return;
    const st = viewState.register, rp = viewState.reports;
    switch (k) {
      case 'fAcct': st.acct = el.value; st.sel.clear(); st.limit = 300; break;
      case 'fRange': st.range = el.value; if (el.value !== 'custom') { const r = ranges()[el.value]; st.from = r[1]; st.to = r[2]; } break;
      case 'fFrom': st.from = el.value; break;
      case 'fTo': st.to = el.value; break;
      case 'fUncat': st.uncat = el.checked; break;
      case 'fPhoto': st.photo = el.value; st.sel.clear(); st.limit = 300; break;
      case 'fAI': st.ai = el.checked; st.sel.clear(); st.limit = 300; break;
      case 'fGroup': st.group = el.checked; st.sel.clear(); break;
      case 'gcat': {
        const ids = el.closest('tr').dataset.ids.split(','), c = acc(el.value); if (!c) return;
        const first = S.txns.find(x => x.id === ids[0]);
        const r = applyToGroup(ids, c.id); save(); updateBadge();
        const mk = first && !c.sys ? suggestMatch(first.payee) : '';
        const msg = r.n + ' transaction' + (r.n === 1 ? '' : 's') + ' put under ' + c.name + (r.skipped ? ' · ' + r.skipped + ' skipped (money coming in can\'t be income)' : '');
        if (mk && !S.rules.some(x => x.match.toLowerCase() === mk.toLowerCase())) toast(msg + '.', 'Do this every time for ' + mk, () => { S.rules.push({ id: uid(), match: mk, sign: first.amount < 0 ? 'out' : 'in', categoryId: c.id, rename: '' }); const n2 = applyRulesToUncat(); save(); render(); toast('Bank Rule made for ' + mk + (n2 ? ' · ' + n2 + ' more categorized' : '')); });
        else toast(msg);
        learnt(ids);   // the rest of this payee follow (autobooks.js); its message has the Undo
        setTimeout(render, 200);
        return;
      }
      case 'gstore': {
        const ids = el.closest('tr').dataset.ids.split(',');
        ids.forEach(id => { const t = S.txns.find(x => x.id === id); if (!t) return; if (el.value) t.store = el.value; else delete t.store; });
        save(); toast('Store set for ' + ids.length + ' transaction' + (ids.length === 1 ? '' : 's'));
        return;
      }
      case 'fStore': st.store = el.value; st.sel.clear(); st.limit = 300; break;
      case 'rStore': rp.store = el.value; break;
      case 'store': {
        const t = S.txns.find(x => x.id === el.closest('tr').dataset.id); if (!t) return;
        if (el.value) t.store = el.value; else delete t.store;
        save(); toast('Store set to ' + (el.value ? storeName(el.value) : storeName(storeOf(t)) ? storeName(storeOf(t)) + " (the account's store)" : 'no store'));
        if (st.store !== 'all') setTimeout(render, 250);
        return;
      }
      case 'fIgn': st.showIgn = el.checked; st.sel.clear(); break;
      case 'cat': {
        const t = S.txns.find(x => x.id === el.closest('tr').dataset.id);
        if (t.transferWith && el.value !== t.categoryId) { const h = S.txns.find(x => x.id === t.transferWith); if (h) { delete h.matchOf; h.ignored = false; } delete t.transferWith; }
        if (!allowedCat(t, el.value)) { toast('Money coming into a bank or card account isn\'t income. Record income with "Record income".'); render(); break; }
        delete t.why;
        t.categoryId = el.value; const c = acc(el.value);
        if (c.sys === 'uncatIn' || c.sys === 'uncatOut') t.categoryId = defaultCat(t);
        save();
        const sk = similarKey(t);   // same "similar" test as the grouped list (keeps X0163 SI apart from X0163 AR)
        const followed = !c.sys && learnt([t.id]);
        if (followed) { setTimeout(render, 250); return; }
        const similar = c.sys ? [] : S.txns.filter(x => x !== t && !x.ignored && isUncat(x) && similarKey(x) === sk && allowedCat(x, c.id));
        if (similar.length) toast('Categorized as ' + c.name + '.', 'Also do ' + similar.length + ' more from ' + t.payee, () => { similar.forEach(x => { x.categoryId = c.id; delete x.why; }); save(); render(); toast(similar.length + ' more categorized'); });
        if (st.uncat) setTimeout(render, 250); else { el.classList.toggle('uncat', isUncat(t)); updateBadge(); }
        return;
      }
      case 'impTarget': { const s = viewState.import.pending.find(x => x.key === el.closest('.stmt').dataset.key); s.target = el.value; if (s.source === 'csv') { s.csvAuto = false; csvRebuild(s); } break; }
      case 'loanTarget': { const s = viewState.import.pending.find(x => x.key === el.closest('.stmt').dataset.key); s.loanUi.target = el.value; s.loanUi.auto = ''; break; }
      case 'loanIntCat': { const s = viewState.import.pending.find(x => x.key === el.closest('.stmt').dataset.key); s.loanUi.intCat = el.value; break; }
      case 'loanOpen': { const s = viewState.import.pending.find(x => x.key === el.closest('.stmt').dataset.key); s.loanUi.openOn = el.checked; break; }
      case 'csvKind': { const s = viewState.import.pending.find(x => x.key === el.closest('.stmt').dataset.key); s.csv.newKind = el.value; csvRebuild(s); break; }
      case 'csvCol': {
        const s = viewState.import.pending.find(x => x.key === el.closest('.stmt').dataset.key), r = el.dataset.role, M = s.csv.map; M[r] = +el.value;
        if (r === 'amount' && M.amount >= 0) { M.debit = -1; M.credit = -1; } else if ((r === 'debit' || r === 'credit') && M[r] >= 0) M.amount = -1;
        csvRebuild(s); break;
      }
      case 'scanDate': case 'scanPayee': case 'scanAmt': case 'scanConfirm': {
        const s = viewState.import.pending.find(x => x.key === el.closest('.stmt').dataset.key);
        if (k === 'scanConfirm') { s.scan.confirmed = el.checked; break; }
        const t = s.txns[+el.closest('tr').dataset.ri]; if (k === 'scanDate') t.date = el.value; else if (k === 'scanPayee') t.payee = el.value; else t.amount = Math.round((parseFloat(el.value) || 0) * 100) / 100;
        t._fixed = true; scanRevalidate(s); break;
      }
      case 'impOpen': { const s = viewState.import.pending.find(x => x.key === el.closest('.stmt').dataset.key); s.setOpening = el.checked; return; }
      case 'dashRange': viewState.dashboard.range = el.value; break;
      case 'ledgerAcct': rp.ledgerAcct = el.value; break;
      case 'rRange': rp.range = el.value; if (el.value === 'custom' && !rp.from) { rp.from = firstDate(); rp.to = today(); } break;
      case 'rFrom': rp.from = el.value; break;
      case 'rTo': rp.to = el.value; break;
      case 'rAsOf': rp.range = 'custom'; rp.to = el.value; rp.from = rp.from || ''; break;
      case 'rAcct': rp.detailAcct = el.value; break;
      case 'qbOpen': viewState.qb.skipOpening = !el.checked; break;
      case 'sTheme': S.theme = el.value; save(); applyTheme(); return;
      case 'sSmart': S.smartCats = el.checked; save(); toast(el.checked ? 'Known merchants will be categorized automatically' : 'Automatic merchant categories turned off'); return;
      default: return;
    }
    render();
  });
  let qTimer;
  main.addEventListener('input', e => {
    const el = e.target, k = el.dataset.input; if (!k) return;
    if (k === 'fQ') { clearTimeout(qTimer); qTimer = setTimeout(() => { viewState.register.q = el.value; render(); const q = $('#fQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 200); }
    if (k === 'qbCo') viewState.qb.company = el.value;
    if (k === 'impName') { const s = viewState.import.pending.find(x => x.key === el.closest('.stmt').dataset.key); s.newName = el.value; if (s.csv) s.csv.nameEdited = true; }
    if (k === 'loanName') { const s = viewState.import.pending.find(x => x.key === el.closest('.stmt').dataset.key); s.loanUi.newName = el.value; const b = el.closest('.stmt').querySelector('[data-act=loanEnter]'); if (b) { const why = loanBlock(s, loanPlanFor(s)); b.disabled = !!why; if (why) b.textContent = why; else { const p = loanPlanFor(s); b.textContent = 'Enter ' + p.todo + ' payment' + (p.todo === 1 ? '' : 's'); } } }
    if (k === 'impBal') viewState.import.pending.find(x => x.key === el.closest('.stmt').dataset.key).balInput = parseFloat(el.value);
  });

  // Keyboard: Ctrl+N new transaction, Ctrl+I import
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !navBackdrop.hidden) { setMobileMenu(false); navToggle.focus(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openQuickSearch(); return; }
    if (!e.ctrlKey || search.open || !$('#modal').hidden) return;
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); txnModal(null); }
    if (e.key === 'i' || e.key === 'I') { e.preventDefault(); go('import'); }
  });

  // Electron menu hooks (no-ops in a browser)
  window.ledgerDesk = { go, newTxn: () => txnModal(null), newIncome: () => incomeModal(null), backup: acts.backup };

  // Reload when the books file is changed outside the app (a restored copy, a synced copy, or Claude updating it)
  let pendingExternal = null;
  function adoptExternal(text) {
    try {
      const data = JSON.parse(text);
      if (!data || !Array.isArray(data.accounts) || !Array.isArray(data.txns)) return false;
      BASE = text; S = data; migrate(); if (HR) SEEN = HR.snap(S); viewState.register.sel.clear(); pendingExternal = null;
      if (!$('#modal').hidden) closeModal();
      updateBadge(); render(); fillCompanies();
      return true;
    } catch (e) { return false; }
  }
  function applyExternal(text) {
    if (!$('#modal').hidden) { pendingExternal = text; return; }
    try {
      const data = JSON.parse(text);
      if (!data || !Array.isArray(data.accounts) || !Array.isArray(data.txns)) return;
      const before = S.txns.length;
      BASE = text; S = data; migrate(); if (HR) SEEN = HR.snap(S); viewState.register.sel.clear();
      updateBadge(); render();
      const diff = S.txns.length - before;
      toast('Books updated from file' + (diff > 0 ? ' · ' + diff + ' new transactions' : ''));
    } catch (e) {}
  }
  // For add-on screens (AI Assistant, server logins). They use these instead of reaching into the app.
  window.ledgerDeskApp = {
    get S() { return S; }, C, M, views, acts, afterRender, viewState, go, render, save, toast, modal, closeModal, confirmBox,
    acc, sysAcc, isUncat, live, allowedCat, defaultCat, isBankDeposit, catOptions, sortAccs, registers, memorized, suggestMatch,
    esc, money, usDate, uid, today, ranges, reportRange, TYPE_LABEL, similarKey, similarGroups, storeOf, storeName, storeOptions, journals, updateBadge, txnModal, incomeModal, doImport, readFiles, deleteTxns, ignoreTxns, matchTransfers, cardPay, smartCategorizeExisting, autoCategorize, applyRulesToUncat, applyToGroup, get view() { return view; },
    dashboardData, registerRows, sampleBanner, stores, lockedOn, downloadFile, canEdit,
    note: words => { notes.push(String(words)); },   // one more line for the history with the next save
    // the whole books replaced by an automatic backup (history.js). The month lock does not hold this back: only the owner is offered it.
    replaceBooks(data, words) { const trash = S.photoTrash; S = data; if (trash) S.photoTrash = trash; migrate(); notes.push(words); passLock = true; try { return save(); } finally { passLock = false; viewState.register.sel.clear(); render(); fillCompanies(); } },
    companies: CO ? { current: () => CUR, list: () => CO.list().list, add: addCompanyModal, switchTo: async f => { save(); await CO.switchTo(f); } } : null
  };
  if (FILE) FILE.onExternalChange(applyExternal);
  setInterval(() => { if (pendingExternal && $('#modal').hidden) { const t = pendingExternal; pendingExternal = null; applyExternal(t); } }, 1000);

  migrate(); if (HR) SEEN = HR.snap(S);
  cardPay();   // card payments already in the books
  if (S.pendingSmart) {
    delete S.pendingSmart;
    const m = matchTransfers(), n = smartCategorizeExisting();
    if (n || m) setTimeout(() => toast('Updated your books: ' + [n ? n + ' transactions categorized' : '', m ? m + ' card payment' + (m === 1 ? '' : 's') + ' matched to your bank' : ''].filter(Boolean).join(' · ') + '. Look for “Auto” under each category.'), 400);
  }
  save(); starting = false;
  render();
  if (CO) { fillCompanies(); $('#coSel').addEventListener('change', onCompanyPick); }
})();
