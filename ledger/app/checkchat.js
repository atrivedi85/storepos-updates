/* Ledger Desk AI chat: going through the checks. "Go through the checks" (or a statement PDF, or a photo of a check) brings up one check
   at a time with its picture. The person types what it was for; the AI only turns those words into a category; nothing is filed until
   Yes (pressed or typed). The picture stays with the transaction, locked like every other photo. Uses the chat of aichat.js (ST.kit).
   Reading the typed words is in checkchat-rules.js. Loaded by bridge.js after the other chat files, so it sees typed words first. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, W = window.LedgerCheckWords, R = window.LedgerDoBooksRules;
  if (!L || !SV || !W || !L.viewState.ai || !L.viewState.ai.kit) return;
  const { C, acts, afterRender, esc, money, usDate, acc, toast } = L;
  const ST = L.viewState.ai, K = ST.kit, BK = ST.bk, S = () => L.S, H = () => ST.h || {};
  const { say, me, next, draw, busy, plural } = K;
  const lineOf = x => S().txns.find(t => t.id === x.tid);
  const canEdit = () => SV.current().role !== 'view';
  const MANY = 3;
  const CK = () => window.LedgerCheckPics;
  const needPics = t => !!CK() && !CK().noPics && CK().needs(t);   // no picture yet: not asked one by one, the upload card is
  const picsItem = () => ({ type: 'checkpics' });
  const isPics = x => !!x && x.type === 'checkpics';

  // ---------------- which lines are checks ----------------
  const isCheck = t => t.amount < 0 && (acc(t.accountId) || {}).type === 'asset' && window.LedgerPayee.clean(t.payee, { own: [] }).skip === 'check';
  const waiting = () => (H().candidates ? H().candidates() : []).filter(isCheck);
  const item = t => ({ type: 'check', tid: t.id, x: { tid: t.id, n: W.numberOf(t), amount: -t.amount, date: t.date, payee: (t.checkRead || {}).payee || '', memo: (t.checkRead || {}).memo || '', cat: '' } });
  const isMine = x => !!x && x.type === 'check';
  const left = () => BK.q.filter(isMine).length + (isMine(BK.cur) ? 1 : 0);

  // ---------------- what is suggested: only from the name read on the check (checkpics.js) ----------------
  function guess(x) {
    const t = lineOf(x), c = x.x; if (!t || c.cat || c.looked || !c.payee || !CK()) return; c.looked = true;
    const p = CK().suggestFor(t, c.payee);
    if (p) { c.cat = p.catId; c.ai = ''; c.why = p.why; }
  }

  // ---------------- the question ----------------
  const picOf = x => x.x.thumb || (BK.pics || {})[x.tid] || '';
  function pic(x) {
    const p = picOf(x), t = lineOf(x);
    if (p) return `<div class="bk-pic"><img src="${p}" alt="Picture of check ${esc(x.x.n || '')}" data-act="ckZoom" style="cursor:zoom-in"></div>`;
    if (t.att && t.att.length) { load(x, t); return '<p class="small muted" style="margin:0 0 6px"><span class="spin"></span>Opening the picture…</p>'; }
    return '';
  }
  const loading = new Set();
  async function load(x, t) {
    if (loading.has(t.id)) return; loading.add(t.id);
    const was = L.S;
    try { const p = await window.ledgerPhotos.open(t.att.slice(0, 1)); (BK.pics || (BK.pics = {}))[t.id] = p[0]; }
    catch (e) { x.noPic = true; (BK.pics || (BK.pics = {}))[t.id] = ''; if (L.S === was) toast('The picture of this check could not be opened.'); }
    if (BK.cur === x) { BK.curN = ST.stamp(); draw(); }
  }
  const goesTo = c => (c.cat ? (acc(c.cat) || {}).name : c.newCat ? c.newCat.name : '');
  ST.checkCard = x => {
    const c = x.x, t = lineOf(x); if (!t) return '';
    if (!c.payee && t.checkRead) { c.payee = t.checkRead.payee; c.memo = c.memo || t.checkRead.memo; }
    if (!c.warn && t.checkRead) c.warn = t.checkRead.warn || '';
    guess(x);
    const name = goesTo(c), bankSays = W.leftover(t);
    const facts = `<b>${c.n ? 'Check #' + esc(c.n) : 'A check'}</b> for <b>${money(-t.amount)}</b> · ${usDate(t.date)} · ${esc((acc(t.accountId) || {}).name || '')}`;
    const more = left() - 1, end = more > 0 ? `<div class="small muted" style="margin-top:6px">${plural(more, 'more check')} after this.</div>` : '';
    const skips = `<button class="btn sm" data-act="bkSkip">Skip</button>${left() >= MANY ? '<button class="btn sm" data-act="ckSkipAll">Skip all checks for now</button>' : ''}`;
    if (x.said) return `Got it. ${facts}${c.payee ? ', paid to <b>' + esc(c.payee) + '</b>' : ''}, goes under <b>${esc(name)}</b>${c.newCat ? ' (a new category)' : ''}. Right?
      <div class="bk-btns"><button class="btn sm primary" data-act="ckYes">Yes</button><button class="btn sm" data-act="ckNo">No</button></div><div class="small muted" style="margin-top:6px">Or type yes, or tell me what to change.</div>`;
    const has = picOf(x) || (t.att && t.att.length && !x.noPic);
    return `${pic(x)}${facts}${bankSays ? `<div class="small muted" style="margin-top:4px">The bank wrote: ${esc(bankSays)}</div>` : ''}
      ${c.warn ? `<div class="neg" style="margin-top:4px">⚠️ ${esc(c.warn)}</div>` : ''}
      ${c.payee ? `<div style="margin-top:4px">It looks like it was paid to <b>${esc(c.payee)}</b>${c.memo ? '. The memo says “' + esc(c.memo) + '”' : ''}.</div>` : has ? '<div style="margin-top:4px">I couldn’t read who it was paid to.</div>' : `<div style="margin-top:4px">I don’t have a picture of this one. Press <b>+</b> to add a photo or the bank’s PDF statement, or answer without it.</div>`}
      <div style="margin-top:8px">${name ? `My guess is <b>${esc(name)}</b>${c.why ? ' (' + esc(c.why) + ')' : ''}. <b>Is that right?</b> If not, type what it was for.` : c.payee ? '<b>What was it for?</b> Just type it in the box below.' : '<b>Who was it paid to, and what was it for?</b> For example: paid to Mike for AC repair'}</div>
      <div class="bk-btns">${name ? '<button class="btn sm primary" data-act="ckYes">Yes</button>' : ''}${skips}</div>${end}`;
  };

  // ---------------- answers ----------------
  // an answered check takes the name on it, its number and what it was for. The bank's own words are kept in origPayee.
  function nameCheck(t, c) {
    const had = W.numberOf(t), memo = t.memo || '';
    if (c.payee) { if (!t.origPayee) t.origPayee = t.payee; t.payee = c.payee; }
    const n = c.n || had;
    if (n) t.checkNum = String(Number(n));
    const note = [n && !(had && memo.includes(had)) ? 'Check #' + n : '', c.words || c.memo].filter(Boolean).join(' · ');
    if (note && !memo.includes(note)) t.memo = (memo ? memo + ' · ' : '') + note;
    delete t.checkRead;
  }
  ST.nameCheck = nameCheck;
  function save(x) {
    const c = x.x, t = lineOf(x);
    if (!t || !L.isUncat(t)) { say('That check was already sorted somewhere else.'); return next(); }
    const before = JSON.parse(JSON.stringify(t)); let made = '', catId = c.cat;
    if (!catId && c.newCat) {
      const have = R.sameName(S().accounts.filter(a => !a.archived), c.newCat.name);
      if (have) catId = have.id; else { catId = made = L.uid(); S().accounts.push({ id: made, name: c.newCat.name, type: c.newCat.type, detail: 'other', sys: '' }); }
    }
    if (!catId || !L.allowedCat(t, catId)) return;
    nameCheck(t, c);
    t.categoryId = catId; t.why = c.words ? 'You told the AI: ' + c.words : 'You confirmed the AI’s guess'; delete t.auto;
    H().logResult(t, c.ai === catId ? c.ai : '', catId);
    BK.checkUndo = { before, x, made, book: L.S };
    L.save(); L.updateBadge(); BK.stats.asked++;
    if (window.LedgerAutoBooks) window.LedgerAutoBooks.learn([t.id]);   // a named check: the same name's others follow
    say(`Saved. ${c.n ? 'Check #' + esc(c.n) : 'The check'}${c.payee ? ', ' + esc(c.payee) : ''}, is under <b>${esc(acc(catId).name)}</b>.${c.payee ? ' Next time I’ll suggest that for this name.' : ''} <button class="link" data-act="ckUndo" data-id="${esc(t.id)}">Undo</button>`);
    next();
  }
  acts.ckYes = () => { const x = BK.cur; if (isMine(x) && goesTo(x.x)) { me('Yes'); save(x); } };
  function no(x) {
    const c = x.x; c.cat = ''; c.newCat = null; c.looked = true; c.why = ''; c.words = ''; x.said = false;
    say('OK, not that. Tell me what it was for, or type the category.'); BK.curN = ST.stamp(); draw();
  }
  acts.ckNo = () => { if (isMine(BK.cur)) { me('No'); no(BK.cur); } };
  acts.ckSkipAll = () => {
    const n = left(); me('Skip all checks for now');
    BK.q = BK.q.filter(x => !isMine(x)); BK.stats.skipped += n; say(`I left ${plural(n, 'check')} for later. Type <b>go through the checks</b> any time.`); next();
  };
  acts.ckUndo = b => {
    const u = BK.checkUndo; if (!u || u.book !== L.S || (b && b.dataset && b.dataset.id !== u.x.tid)) { toast('Only the last check can be undone here. Change older ones by telling me, for example “move check 1042 to Supplies”.'); return; }
    const i = S().txns.findIndex(t => t.id === u.x.tid); BK.checkUndo = null; if (i < 0) return;
    const now = S().txns[i]; if (now.att) u.before.att = now.att;   // a picture that arrived meanwhile stays
    S().txns[i] = u.before;
    if (S().aiLog) S().aiLog = S().aiLog.filter(e => e.id !== u.x.tid);
    if (u.made && !S().txns.some(t => t.categoryId === u.made || t.accountId === u.made)) S().accounts = S().accounts.filter(a => a.id !== u.made);
    L.save(); L.updateBadge(); say('Undone. Here is that check again.');
    Object.assign(u.x.x, { cat: '', newCat: null, words: '', looked: false, why: '' }); u.x.said = false;
    if (BK.cur) BK.q.unshift(BK.cur); BK.q.unshift(u.x); BK.cur = null; BK.started = true; BK.stats.asked = Math.max(0, BK.stats.asked - 1); next();
  };
  acts.ckZoom = () => {
    const x = BK.cur, p = isMine(x) && picOf(x); if (!p) return;
    L.modal(`<h2>Check ${esc(x.x.n || '')}</h2><img src="${x.x.big || p}" alt="Picture of the check" style="width:100%;border-radius:6px"><div class="actions"><button class="btn" id="ckZ">Close</button></div>`, card => { card.querySelector('#ckZ').onclick = L.closeModal; });
  };

  async function words(x, q) {
    await null;   // the box is emptied first
    const c = x.x, t = lineOf(x); if (!t) return next();
    const said = W.read(q), every = H().categoryList().filter(a => L.allowedCat(t, a.id)).concat(R.missing(S().accounts, ['expense', 'equity', 'asset'])), cats = W.allowed(q, every);
    if (said.payee) { c.payee = said.payee; c.looked = false; }
    if (said.payee && !said.purpose) {   // only who it was
      if (!x.said) { c.cat = ''; c.newCat = null; c.why = ''; }
      BK.curN = ST.stamp(); return draw();
    }
    const take = (a, ai) => { c.cat = a.id || ''; c.newCat = a.id ? null : { name: a.name, type: a.type }; c.ai = ai ? a.id || '' : ''; c.words = said.purpose; c.why = ''; x.said = true; BK.curN = ST.stamp(); };
    const named = W.category(said.purpose, cats) || W.named(said.payee ? said.purpose : q, cats);
    if (named) { take(named, false); return draw(); }
    const sorry = m => { say(m, 'err'); ST.draft = q; const el = document.querySelector('#askQ'); if (el) el.value = q; draw(); };   // the words stay in the box
    if (!K.ready()) return sorry('The AI computer isn’t ready right now. You can still type the name of a category, like “Repairs & Maintenance”.');
    if (window.LedgerAI && !(await window.LedgerAI.ready())) return sorry('AI is turned off for this company. You can still type the name of a category.');
    busy('Thinking…');
    try {
      const r = await ST.sayToAI(Object.assign({}, t, { payee: c.payee || t.payee }), said.purpose, cats), hit = r.results && r.results[0], a = hit && cats.find(z => z.name === hit.category);
      if (a) take(a, true); else say('I couldn’t tell where that goes. Say it another way, or type the name of a category.');
    } catch (e) { sorry('The AI stopped: ' + esc(e.message) + '. Your check is still here, try again.'); }
    if (BK.cur === x) BK.curN = ST.stamp();
    busy('');
  }

  // ---------------- "go through the checks" ----------------
  function start(q, upload) {   // upload: the statements card first
    me(q);
    if (!canEdit()) { say('You can only view this company, so the checks can’t be sorted here.'); return draw(); }
    const have = new Set(BK.q.concat(BK.cur || []).filter(isMine).map(x => x.tid)), list = waiting().filter(t => !have.has(t.id));
    const all = BK.q.filter(isMine).concat(isMine(BK.cur) ? [BK.cur] : []), rest = BK.q.concat(BK.cur || []).filter(x => !isMine(x));
    const pics = x => !!(picOf(x) || (lineOf(x) || {}).att || (lineOf(x) || {}).checkRead);
    const every = all.concat(list.map(item)).sort((a, b) => pics(b) - pics(a) || b.x.amount - a.x.amount);
    const blind = every.filter(x => !pics(x) && needPics(lineOf(x))), items = every.filter(x => blind.indexOf(x) < 0);
    const card = blind.length ? [picsItem()] : [];
    BK.q = (upload ? card.concat(items) : items.concat(card)).concat(rest.filter(x => !isPics(x))); BK.cur = null;
    if (!every.length) { say('Every check has a category. 👍'); if (BK.q.length) next(); else draw(); return; }
    BK.started = true;
    const n = items.filter(pics).length;
    if (!items.length || upload && blind.length) say(`You have <b>${plural(every.length, 'check')}</b> with no category.`);
    else say(`You have <b>${plural(every.length, 'check')}</b> with no category${n && n < every.length ? `, ${n} with a picture, which come first` : ''}. I’ll show you one at a time. Tell me what each was for and I’ll put it in the right place.`);
    next();
  }
  // "Go through the checks" without pictures: the old one-by-one way, for this sitting
  function blindly() {
    if (!CK()) return;
    CK().noPics = true; CK().clear();
    const have = new Set(BK.q.filter(isMine).map(x => x.tid)), more = waiting().filter(t => !have.has(t.id)).map(item);
    const list = BK.q.filter(isMine).concat(more).sort((a, b) => b.x.amount - a.x.amount);
    BK.q = list.concat(BK.q.filter(x => !isMine(x) && !isPics(x))); BK.cur = null; BK.started = true;
    say('OK. I’ll ask about them one at a time, without pictures.');
    next();
  }
  const noPicLines = () => waiting().filter(t => CK() && CK().needs(t));
  function leavePics() {
    const n = noPicLines().length; BK.stats.skipped += n; CK().clear();
    BK.q = BK.q.filter(x => !isPics(x)); say(`I left ${plural(n, 'check')} for later. Type <b>go through the checks</b> any time.`); next();
  }
  ST.picsCard = () => {
    const K2 = CK(); if (!K2) return '';
    const list = waiting(), need = list.filter(K2.needs).length, P = K2.state;
    const head = need ? `<b>${need === 1 ? '1 check needs' : need.toLocaleString('en-US') + ' checks need'} a picture.</b><div style="margin-top:6px">Upload the PDF bank statements and I’ll show you each check.</div>` : '<b>Every check has its picture.</b>';
    if (P && P.busy) return `${head}${K2.statusHtml()}${K2.monthsHtml(list)}<div class="bk-btns"><button class="btn sm ckp-b" data-act="ckpStop">Stop</button></div>`;
    const ready = list.filter(t => !K2.needs(t)).length, report = P ? K2.statusHtml() : '';
    const show = P && ready ? `<button class="btn primary ckp-go" data-act="ckpShow">Show me the ${ready === 1 ? 'check' : ready + ' checks'} with pictures</button>` : '';
    return `${head}${report}${K2.monthsHtml(list)}${show}${need ? `<button class="btn ${show ? '' : 'primary '}ckp-go" data-act="ckpUp">Upload PDF statements</button><div class="small muted" style="margin-top:4px">Several at once is fine. You can also drop them on this card. Nothing is imported: I only take the check pictures.</div>` : ''}
      <div class="bk-btns">${P && P.again.length ? '<button class="btn sm ckp-b" data-act="ckpAgain">Try again</button>' : ''}${need ? '<button class="btn sm ckp-b" data-act="ckpBlind">I know them: ask me without pictures</button><button class="btn sm ckp-b" data-act="ckpLeave">Leave the checks for now</button>' : ''}</div>`;
  };
  acts.ckpUp = () => { if (CK()) CK().choose('chat'); };
  acts.ckpStop = () => { if (CK()) CK().stop(); };
  acts.ckpAgain = () => { if (CK()) CK().retry(); };
  acts.ckpBlind = () => { me('I know them: ask me without pictures'); blindly(); };
  acts.ckpLeave = () => { me('Leave the checks for now'); leavePics(); };
  acts.ckpShow = () => {
    me('Show me the checks'); CK().clear();
    const have = new Set(BK.q.filter(isMine).map(x => x.tid));
    const ready = waiting().filter(t => !CK().needs(t) && !have.has(t.id)).map(item);
    const list = BK.q.filter(isMine).concat(ready).sort((a, b) => b.x.amount - a.x.amount);
    BK.q = list.concat(noPicLines().length ? [picsItem()] : [], BK.q.filter(x => !isMine(x) && !isPics(x))); BK.cur = null; BK.started = true;
    next();
  };
  // the card moves on as the files are read (also when the files came from "+")
  if (CK()) CK().watch(() => {
    const P = CK().state; if (!P || P.from !== 'chat') return;
    if (!isPics(BK.cur)) {
      if (!BK.q.some(isPics) && P.busy) BK.q.unshift(picsItem());
      const i = BK.q.findIndex(isPics);
      if (i >= 0) { if (BK.cur) BK.q.unshift(BK.cur); BK.cur = BK.q.splice(BK.q.findIndex(isPics), 1)[0]; BK.started = true; }
    }
    if (isPics(BK.cur)) BK.curN = ST.stamp();
    draw();
  });
  afterRender.ai = (prev => () => {
    if (prev) prev();
    const el = document.querySelector('#bkCard');
    if (!el || !isPics(BK.cur) || !canEdit()) return;
    el.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); el.classList.add('ckp-drop'); });
    el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('ckp-drop'); });
    el.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); el.classList.remove('ckp-drop'); const box = document.querySelector('#bkDrop'); if (box) box.classList.remove('bk-over'); if (CK()) CK().add(e.dataTransfer.files, 'chat'); });
  })(afterRender.ai);
  acts.ckStart = b => {
    if (BK.busy) return;
    const words = String((b && b.textContent) || '').trim();
    start(words || 'Go through the checks', /^Upload/.test(words));
  };
  // the one button for the checks (chat, More tools, the card on the dashboard): it opens the upload card or the checks themselves
  ST.checkButton = (cls, act) => {
    const list = canEdit() && !isMine(BK.cur) && !isPics(BK.cur) ? waiting() : []; if (!list.length) return '';
    const need = list.filter(needPics).length, n = need || list.length, what = n === 1 ? 'check' : n.toLocaleString('en-US') + ' checks';
    return `<button type="button" class="${cls}" data-act="${act || 'ckStart'}">${need ? 'Upload statements for the ' : 'Show me the '}${what}</button>`;
  };

  // ---------------- what is typed: this sees it first ----------------
  const accountNamed = (list, q) => { const w = W.tokens(q); const hit = w.length ? list.filter(a => { const have = W.tokens(a.name); return w.every(y => have.includes(y)); }) : []; return hit.length === 1 ? hit[0] : null; };
  function typed(q) {
    if (BK.busy) return false;
    if (W.isStart(q)) { start(q); return true; }
    const x = BK.cur, a = W.short(q);
    if (a === 'undo' && BK.checkUndo && BK.checkUndo.book === L.S) { me(q); acts.ckUndo(); return true; }
    if (!x) return false;
    const answer = m => { me(q); say(m); draw(); return true; };
    if (isPics(x)) {
      if (CK().state && CK().state.busy) return false;
      if (a === 'skip' || a === 'skipall') { me(q); leavePics(); return true; }
      if (/\bwithout (?:the )?pictures?\b|^i know them\b/i.test(q)) { me(q); blindly(); return true; }
      return false;
    }
    if (isMine(x)) {
      if (a === 'skipall') { acts.ckSkipAll(); return true; }
      if (a === 'skip') { me(q); BK.stats.skipped++; next(); return true; }
      if (a === 'yes') { me(q); if (goesTo(x.x)) save(x); else { say('Tell me what it was for first.'); draw(); } return true; }
      if (a === 'no') { me(q); no(x); return true; }
      if (W.isQuestion(q) || (ST.isCommand && ST.isCommand(q) && !W.aboutThis(q))) return false;
      me(q); draw(); words(x, q); return true;
    }
    if (x.type === 'group') {
      if (a === 'yes') { if (x.cat || (x.said && x.newCat)) { acts.bkYes(); return true; } return answer('Tell me what it was for first.'); }
      if (a === 'no') { me(q); x.cat = ''; x.newCat = null; x.said = false; say('OK. What was it for?'); BK.curN = ST.stamp(); draw(); return true; }
      if (a === 'skip' || a === 'skipall') { acts.bkSkip(); return true; }
    }
    if (x.type === 'doc') {
      if (a === 'yes' && document.querySelector('#bkCard [data-act=bkDoc]')) { acts.bkDoc(); return true; }
      if (a === 'no') return answer('OK, nothing is saved. Change what is wrong in the boxes, or press Skip.');
      if ((a === 'skip' || a === 'skipall') && acts.bkSkip) { acts.bkSkip(); return true; }
    }
    if (x.type === 'cardpay') {
      if (a === 'skip' || a === 'skipall') { acts.bkSkip(); return true; }
      if (a === 'yes' || a === 'no') return answer('Press the button for the account it was, or type its name. Nothing is recorded until then.');
      const to = Array.from(document.querySelectorAll('#bkCard [data-act=bkCardFrom]')).map(b => ({ id: b.dataset.to, name: b.textContent, b }));
      // "it was from business checking" names the account as well as "business checking" does
      const named = q.replace(/^(?:(?:it|that|this|they|these|those)(?: was| were| is| are| came| got paid)? )?(?:(?:was |were )?paid )?(?:(?:from|with|by|to|out of|using) )?(?:(?:the|my|our) )?/i, '').replace(/[.!]+$/, '').replace(/ account$/i, '');
      const hit = a || W.isQuestion(q) ? null : accountNamed(to, q) || accountNamed(to, named); if (hit) { acts.bkCardFrom(hit.b); return true; }
    }
    return false;
  }
  const baseAsk = acts.aiAsk;
  acts.aiAsk = (...args) => {
    const el = document.querySelector('#askQ'), q = el ? el.value.trim() : '';
    if (q && !ST.asking && typed(q)) { const now = document.querySelector('#askQ'); if (now) now.value = ''; ST.draft = ''; return; }
    return baseAsk(...args);
  };

  // ---------------- pictures ----------------
  // Keeps the pictures with their lines, a few at a time. What the AI read goes along, so it can be asked about later too.
  let keeping = Promise.resolve();
  function keep(list) {
    if (!canEdit()) return keeping;
    const book = L.S; list = list.filter(c => c.tid && (c.big || c.thumb));
    return (keeping = keeping.then(async () => {
      for (let i = 0; i < list.length && L.S === book; i += 6) {
        const part = list.slice(i, i + 6).filter(c => { const t = book.txns.find(y => y.id === c.tid); return t && !(t.att && t.att.length); });
        if (!part.length) continue;
        const kept = await window.ledgerPhotos.store(part.map(c => c.big || c.thumb));
        if (L.S !== book) return;
        part.forEach((c, k) => { const t = book.txns.find(y => y.id === c.tid); if (!t || (t.att && t.att.length)) return; t.att = [kept[k]]; if ((c.payee || c.warn) && L.isUncat(t)) t.checkRead = Object.assign({ payee: c.payee || '', memo: c.memo || '' }, c.cat ? { cat: c.cat, why: c.why || '', conf: c.conf || '' } : {}, c.warn ? { warn: c.warn } : {}); });
        L.save();
      }
    }).catch(e => { say('The check pictures could not be kept with your books: ' + esc(e.message), 'err'); draw(); }));
  }
  ST.keepChecks = keep; ST.keepingChecks = () => keeping;
  // checks that were read from a PDF or a photo: into the open questions, first in line. -> how many will be asked
  ST.addChecks = list => {
    const found = list.filter(c => c.tid && !c.done); let asked = 0;
    found.slice().reverse().forEach(c => {
      const t = S().txns.find(y => y.id === c.tid); if (!t || !L.isUncat(t)) return;   // it has a category: only its picture is kept
      const i = BK.q.findIndex(x => isMine(x) && x.tid === c.tid), old = i >= 0 ? BK.q.splice(i, 1)[0] : null, x = old || { type: 'check', tid: c.tid, x: {} };
      const cur = x.x; x.x = Object.assign({}, c, { payee: c.payee || cur.payee || '', cat: x.said ? cur.cat : c.conf === 'low' ? '' : c.cat || '', newCat: x.said ? cur.newCat : null, words: cur.words || '' }); x.noPic = false;
      if (BK.pics) delete BK.pics[c.tid];
      BK.q.unshift(x); asked++;
    });
    keep(found); return asked;
  };
  // a picture dropped in the chat. true = it was a check and is dealt with
  ST.checkPicture = async (img, name, only) => {
    const open = BK.q.find(isMine), front = BK.q[0], here = only && isMine(front) && !picOf(front) && !(lineOf(front) || {}).att ? front : null;
    if (!open && !waiting().length) return false;
    let r; try { busy('Looking for a check in ' + name + '…'); r = await SV.post('/api/ai/check', { image: img }); } catch (e) { return false; }
    const looks = !!(r.checkNumber && (r.amount || r.payee)) || !!(here && (r.payee || r.checkNumber));
    if (!looks) return false;
    const c = { n: r.checkNumber || '', amount: r.amount || 0, date: r.date || '', payee: r.payee || '', memo: r.memo || '', thumb: img, big: img };
    const m = ST.h2.findMatch(c, new Set());
    let tid = m && m.t.id;
    if (!tid && here) { const t = lineOf(here); if (!c.amount || Math.abs(-t.amount - c.amount) < 0.005) tid = here.tid; }
    if (!tid) { say(`${esc(name)}: this is ${c.n ? 'check #' + esc(c.n) : 'a check'}${c.amount ? ' for <b>' + money(c.amount) + '</b>' : ''}, and I don’t see it in your books. Add the bank’s file for that month first.`); return true; }
    const t = S().txns.find(y => y.id === tid);
    c.tid = tid; c.n = W.numberOf(t) || c.n;
    if (c.amount && Math.abs(-t.amount - c.amount) >= 0.005) c.warn = 'The picture looks like ' + money(c.amount) + ', but the bank paid ' + money(-t.amount) + '. Make sure it is the same check.';
    if (!L.isUncat(t)) { ST.addChecks([c]); say(`${esc(name)}: I put this picture with check #${esc(c.n || '?')}, which is already under <b>${esc((acc(t.categoryId) || {}).name || '')}</b>.`); return true; }
    ST.addChecks([c]); return true;
  };
  ST.checksWaiting = waiting; ST.checkItem = item; ST.isCheckLine = isCheck;
})();
