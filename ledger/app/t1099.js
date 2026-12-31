/* Ledger Desk: "1099 forms" page (Dec 25 2026): who needs one, their W-9 details, and the file for whoever sends the forms.
   Rules: t1099-rules.js. Ledger Desk does not send anything to the IRS. Tax numbers stay in the locked books and are shown masked. */
(function () {
  'use strict';
  const L = window.ledgerDeskApp, SV = window.ledgerServer, C = window.LedgerCore || L && L.C, R = window.Ledger1099Rules, T = window.ledgerTax;
  if (!L || !R || !T || !T.bucketOf) return;
  const { views, acts, afterRender, esc, money, usDate, today, uid, acc, modal, closeModal, toast } = L;
  const $ = s => document.querySelector(s), S = () => L.S, $$ = c => money(c / 100), canEdit = () => L.canEdit();
  const me = () => (SV && SV.me ? SV.me.name || SV.me.username : 'You');
  // January to April: last year's forms are what people are working on
  const st = L.viewState.t1099 = { y: String(Number(today().slice(0, 4)) - (Number(today().slice(5, 7)) <= 4 ? 1 : 0)), more: { no: false, small: false } };
  const W9 = 'https://www.irs.gov/pub/irs-pdf/fw9.pdf';
  const book = () => { const x = S().t99 = S().t99 || { co: {}, people: [], y: {} }; const y = x.y[st.y] = x.y[st.y] || { off: {}, p: {} }; return { x, y }; };
  const data = () => R.build(S(), st.y, { live: L.live(), acc, bucket: T.bucketOf, isUncat: L.isUncat, isBankWording: L.C.isBankWording });
  const keep = (words, then) => { L.note(words); if (!L.save()) return false; L.render(); if (then) toast(then); return true; };
  const ensure = r => { const { x } = book(); if (r.person) return x.people.find(p => p.id === r.person.id); const p = { id: uid(), keys: [r.g.key], label: r.label }; x.people.push(p); return p; };
  const mark = p => { const { y } = book(); return y.p[p.id] = y.p[p.id] || {}; };
  const find = id => data().rows.find(r => r.id === id), rowOf = b => find(b.closest('[data-r]').dataset.r);
  const copyText = async (t, ok) => { try { await navigator.clipboard.writeText(t); toast(ok); } catch (e) { toast('Could not copy. Select the text and copy it yourself.'); } };

  // ---------------- the page ----------------
  const CHIP = { w9: ['Needs W-9 details', 'warn'], ready: ['Ready', 'ok'], sent: ['✓ Sent', 'ok'], no: ['Not needed', ''], small: ['Under the limit', ''] };
  function row(r) {
    const k = R.KIND[r.kind], sub = [];
    if (r.state === 'w9' && r.person) sub.push('Missing: ' + r.miss.join(', '));
    if (r.why) sub.push(esc(r.why));
    if (r.card > 0) sub.push($$(r.card) + ' more by card or app, not counted');
    if (r.unsorted > 0) sub.push($$(r.unsorted) + ' has no category yet');
    if (r.state === 'sent' && r.off) sub.push(`<span class="neg">Now ${$$(Math.abs(r.off))} ${r.off > 0 ? 'more' : 'less'} than on the form that was sent (${$$(r.sent.cents)}). It may need a corrected form.</span>`);
    if (r.person && R.maskTin(r.person.tt, r.person.tin)) sub.push(R.tinType(r.person) + ' ' + R.maskTin(r.person.tt, r.person.tin));
    const act = !canEdit() ? '' : r.state === 'w9' ? '<button class="btn sm primary" data-act="t9Edit">Add W-9 details</button>' : r.state === 'ready' ? '<button class="btn sm" data-act="t9Edit">Details</button> <button class="btn sm primary" data-act="t9Sent">Mark as sent</button>' : r.state === 'sent' ? '<button class="btn sm" data-act="t9Edit">Details</button> <button class="btn sm" data-act="t9Unsent">Not sent</button>' : r.guess || (r.person && r.state === 'no') ? '<button class="btn sm" data-act="t9Edit">Change</button>' : '';
    return `<tr data-r="${esc(r.id)}"><td><b>${esc(r.person && r.person.name || r.label)}</b>${sub.length ? `<div class="small muted">${sub.join(' · ')}</div>` : ''}</td><td class="t9-form">${k.form}<div class="small muted">${k.name}</div></td><td class="num"><button class="link" data-act="t9Pays" title="See the payments">${$$(r.cents)}</button><div class="small muted">${r.n} payment${r.n === 1 ? '' : 's'}</div></td><td><span class="chip t9-${CHIP[r.state][1]}">${CHIP[r.state][0]}</span></td><td class="t9-act">${act}</td></tr>`;
  }
  const table = list => `<div class="table-wrap"><table class="t9"><thead><tr><th>Who was paid</th><th>Form</th><th class="num">Paid in ${st.y}</th><th>Status</th><th></th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>`;
  function howToSend(b) {
    const w2 = R.yearOf(S(), st.y).w2, all = b.forms + (Number(w2) || 0), done = b.ready + b.sent;
    return `<div class="panel" style="margin-top:16px"><h2>3. Send them</h2>
      <p class="small muted" style="margin-top:0">Ledger Desk gets everything ready. It does not send anything to the IRS. Your accountant or a paid e-file service does that, and gives each person a copy.</p>
      <div class="toolbar" style="margin-bottom:10px"><button class="btn primary" data-act="t9Csv"${done ? '' : ' disabled'}>Download the list (CSV)</button><button class="btn" data-act="t9Print"${done ? '' : ' disabled'}>Print worksheets</button><span class="small muted">${done} of ${b.forms} form${b.forms === 1 ? '' : 's'} ready${b.w9 ? '; ' + b.w9 + ' still need' + (b.w9 === 1 ? 's' : '') + ' details' : ''}</span></div>
      <p class="small neg" style="margin:0 0 10px">The list and the worksheets show full tax numbers. Give them only to the person who files, and delete the file afterwards.</p>
      <label class="small">How many W-2s does this company send for ${st.y}? <input type="number" id="t9w2" min="0" max="9999" value="${w2 == null ? '' : esc(String(w2))}" placeholder="0" style="width:80px"${canEdit() ? '' : ' disabled'}></label>
      <p class="small" style="margin-bottom:0">${w2 == null ? 'With <b>10 or more</b> forms in all, counting W-2s, the IRS wants them sent electronically. With fewer, official paper forms by mail are allowed too.' : all >= 10 ? `<b>${all} forms in all, counting W-2s: they have to be sent electronically.</b>` : `<b>${all} form${all === 1 ? '' : 's'} in all, counting W-2s.</b> They can go electronically or on the IRS's official paper forms with a Form 1096. A form printed from a website is not accepted for the IRS copy.`}
      The IRS also has a free website for this (IRIS). It needs an access code that typically takes about 45 business days.</p></div>`;
  }
  views.t1099 = () => {
    const b = data(), co = (S().t99 || {}).co || {}, mc = R.missingCo(co), years = [...new Set(L.live().map(t => t.date.slice(0, 4)).concat(st.y, today().slice(0, 4)))].sort().reverse().slice(0, 6);
    const late = today() > b.due.nec, days = Math.round((Date.parse(b.due.nec) - Date.parse(today())) / 864e5), nec = b.need.some(r => r.kind === 'nec'), misc = b.need.some(r => r.kind !== 'nec');
    return `<div class="page-head"><div><h1>1099 forms</h1><p class="sub">People you paid ${$$(b.limit)} or more in ${st.y} for work or rent, by check, cash or bank transfer.</p></div>
        <div class="toolbar" style="margin:0"><label class="field" style="flex-direction:row;align-items:center;gap:6px">Year <select id="t9y">${years.map(v => `<option${v === st.y ? ' selected' : ''}>${v}</option>`).join('')}</select></label></div></div>
      ${canEdit() ? '' : '<div class="notice">This company was shared with you to look at only.</div>'}
      <div class="notice t9-due"><b>1099-NEC forms for ${st.y}: ${usDate(b.due.nec)}</b>, to the IRS and to each person.${late || !b.need.length ? '' : ' That is in ' + days + ' day' + (days === 1 ? '' : 's') + '.'}${misc ? ` Rent (1099-MISC): copy to the person by ${usDate(b.due.copy)}, to the IRS by ${usDate(b.due.misc)}, or ${usDate(b.due.miscPaper)} on paper.` : ''}</div>
      <div class="panel t9-co"><h2>1. Your company</h2>${mc.length ? `<p style="margin:0 0 10px"><span class="chip t9-warn">Missing: ${mc.join(', ')}</span></p>` : `<p style="margin:0 0 10px">${esc(co.name)} · EIN ${R.maskTin(co.tt || 'EIN', co.tin)} · ${esc(co.street)}, ${esc(co.city)}, ${esc(co.state)} ${esc(co.zip)}</p>`}${canEdit() ? `<button class="btn sm${mc.length ? ' primary' : ''}" data-act="t9Co">${mc.length ? 'Fill in' : 'Change'}</button>` : ''}</div>
      <div class="panel" style="margin-top:16px;padding-bottom:4px"><div class="page-head" style="margin:0 0 8px"><div><h2 style="margin:0">2. Who needs one</h2><p class="small muted" style="margin:4px 0 0">${b.need.length ? b.forms + ' form' + (b.forms === 1 ? '' : 's') + ': ' + b.ready + ' ready, ' + b.w9 + ' waiting for W-9 details, ' + b.sent + ' sent' : 'Nobody so far.'}</p></div><div class="toolbar" style="margin:0"><button class="btn sm" data-act="t9Ask">Ask for a W-9…</button>${canEdit() ? '<button class="btn sm" data-act="t9Add">Add someone…</button>' : ''}</div></div>
        ${b.unnamed.n ? `<div class="notice" style="margin-bottom:10px"><b>${b.unnamed.n} payment${b.unnamed.n === 1 ? '' : 's'} (${$$(b.unnamed.cents)}) ${b.unnamed.n === 1 ? 'has' : 'have'} no name</b>, like "Check 1176". Someone may be missing from this list. <button class="link" data-act="t9Unnamed">See them</button></div>` : ''}
        ${b.need.length ? table(b.need) : ''}
        ${[['small', 'Under ' + $$(b.limit) + ', or paid by card'], ['no', 'Probably not needed']].map(([k, n]) => (b[k].length ? `<details class="t9-more" data-more="${k}"${st.more[k] ? ' open' : ''}><summary>${n} (${b[k].length})</summary>${table(b[k].slice(0, 60))}</details>` : '')).join('')}</div>
      ${b.need.length ? howToSend(b) : ''}
      <p class="small muted" style="margin-top:14px">Worked out from your books with the IRS rules for ${st.y} (checked December 2026)${Number(st.y) > 2026 ? '. The limit can change each year: check it for ' + st.y : ''}. A state may want a copy too. Your tax preparer has the final say.</p>`;
  };
  afterRender.t1099 = () => {
    const y = $('#t9y'), w = $('#t9w2'); if (y) y.onchange = e => { e.stopPropagation(); st.y = y.value; L.render(); };
    if (w) w.onchange = e => { e.stopPropagation(); const n = w.value.trim() === '' ? null : Math.max(0, Math.round(Number(w.value) || 0)); const { y: yr } = book(); if (n === null) delete yr.w2; else yr.w2 = n; L.save(); L.render(); };
    document.querySelectorAll('[data-more]').forEach(d => { d.ontoggle = () => { st.more[d.dataset.more] = d.open; }; });
  };

  // ---------------- forms to fill in ----------------
  const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA VI WA WV WI WY'.split(' ');
  const opt = (list, v) => list.map(([k, n]) => `<option value="${k}"${k === (v || '') ? ' selected' : ''}>${esc(n)}</option>`).join('');
  const inp = (n, label, v, more) => `<label class="field">${label}<input name="${n}" value="${esc(v || '')}" autocomplete="off" ${more || ''}></label>`;
  const place = o => `${inp('street', 'Street address', o.street, 'maxlength="35"')}<div class="t9-3">${inp('city', 'City', o.city, 'maxlength="40"')}<label class="field">State<select name="state">${opt([['', '']].concat(STATES.map(x => [x, x])), o.state)}</select></label>${inp('zip', 'ZIP', o.zip, 'inputmode="numeric" maxlength="10"')}</div>`;
  // The number stays hidden (dots) until somebody types a new one or asks to see it
  const tinBox = (label, tt, tin) => `<label class="field">${label}<span class="t9-tin"><input name="tin" type="text" inputmode="numeric" maxlength="11" autocomplete="off" spellcheck="false" data-was="${tin ? 1 : ''}" value="${R.maskTin(tt, tin)}" placeholder="9 digits">${tin ? '<button type="button" class="btn sm" data-show>Show</button>' : ''}</span></label>`;
  const readTin = (f, old) => (f.tin.value.includes('•') ? old || '' : R.digits(f.tin.value));
  const wireTin = (card, tt, tin) => { const i = card.querySelector('[name=tin]'), b = card.querySelector('[data-show]'); i.onfocus = () => { if (i.value.includes('•')) i.select(); }; i.oninput = () => { if (i.value.includes('•')) i.value = i.value.replace(/[^\d-]/g, '').length > 4 ? i.value.replace(/[^\d-]/g, '') : ''; }; if (b) b.onclick = () => { i.value = R.showTin(tt, tin); b.remove(); }; };
  const val = (f, n) => (f[n] ? f[n].value.trim() : ''), addr = v => v.replace(/[.,#]/g, ' ').replace(/\s+/g, ' ').trim();

  acts.t9Co = () => {
    const o = (S().t99 || {}).co || {}, tt = o.tt || 'EIN';
    modal(`<h2>Your company</h2><p class="muted small" style="margin-top:0">Exactly as the IRS knows it: the name and EIN on your IRS letter or tax return.</p><form id="t9f"><div class="grid" style="gap:10px">${inp('name', 'Legal name', o.name || S().company, 'maxlength="80"')}${tinBox('EIN', tt, o.tin)}${place(o)}${inp('phone', 'Phone', o.phone, 'inputmode="tel" maxlength="20"')}</div><p class="small neg" id="t9e" role="alert"></p><div class="actions"><button type="button" class="btn" id="t9x">Cancel</button><button class="btn primary">Save</button></div></form>`, card => {
      const f = card.querySelector('#t9f'); wireTin(card, tt, o.tin); card.querySelector('#t9x').onclick = closeModal;
      f.onsubmit = e => { e.preventDefault(); const n = { tt, name: val(f, 'name'), tin: readTin(f, o.tin), street: addr(val(f, 'street')), city: val(f, 'city'), state: val(f, 'state'), zip: val(f, 'zip'), phone: val(f, 'phone') };
        if (n.tin && R.tinProblem(tt, n.tin)) { card.querySelector('#t9e').textContent = R.tinProblem(tt, n.tin) + '.'; return; }
        book().x.co = n; closeModal(); keep('Changed the company details for 1099 forms', R.missingCo(n).length ? 'Saved. Still missing: ' + R.missingCo(n).join(', ') : 'Saved'); };
    });
  };
  acts.t9Edit = b => edit(rowOf(b));
  function edit(r) {
    const p = r.person || {}, m = r.person ? R.yearOf(S(), st.y).p[r.person.id] || {} : {}, tt = p.tt || 'SSN', law = p.lawyer !== undefined ? p.lawyer : r.law;
    const others = data().rows.filter(x => x.g !== r.g && !x.person).map(x => [x.g.key, x.label]).filter((x, i, a) => a.findIndex(z => z[0] === x[0]) === i).slice(0, 80);
    modal(`<h2>${esc(r.label)}</h2><p class="muted small" style="margin-top:0">Copy these from the W-9 this person filled in and signed.</p><form id="t9f"><div class="grid" style="gap:10px">
      ${inp('name', 'Name (line 1 of the W-9)', p.name, 'maxlength="80"')}${inp('biz', 'Business name (line 2, if any)', p.biz, 'maxlength="80"')}
      <label class="field">Kind (line 3a)<select name="cls">${opt([['', 'Choose…']].concat(Object.entries(R.CLS)), p.cls)}</select></label>
      <div class="t9-2"><label class="field">Tax number is<select name="tt">${opt([['SSN', 'Social Security number or ITIN'], ['EIN', 'EIN (business)']], tt)}</select></label>${tinBox('Tax number', tt, p.tin)}</div>
      ${place(p)}${inp('email', 'E-mail (optional)', p.email, 'type="email" maxlength="80"')}
      <label class="small"><input type="checkbox" class="check" name="lawyer"${law ? ' checked' : ''}> This is a lawyer or law firm (needs a form even if it is a corporation)</label></div>
      <details class="t9-more"${m.no || m.kind || m.held || r.guess || r.state === 'no' ? ' open' : ''}><summary>More for ${st.y}</summary><div class="grid" style="gap:10px;padding-top:8px">
        <label class="field">What was it for?<select name="kind">${opt([['', 'Go by the category: ' + R.KIND[r.kind].long]].concat(Object.entries(R.KIND).map(([k, v]) => [k, v.long + ' (' + v.form + ')'])), m.kind)}</select></label>
        <label class="field">Does this person need a form?<select name="no">${opt([['', 'Yes, if the total is high enough']].concat(Object.entries(R.NO).map(([k, v]) => [k, 'No: ' + v])), m.no)}</select></label>
        ${inp('held', 'Federal tax you held back (usually none)', m.held ? (m.held / 100).toFixed(2) : '', 'inputmode="decimal" placeholder="0.00"')}
        ${others.length ? `<label class="field">Also shows up in the books as<select name="same">${opt([['', 'No other name']].concat(others), '')}</select></label>` : ''}${p.keys && p.keys.length > 1 ? `<p class="small muted" style="margin:0">Names already joined: ${p.keys.map(esc).join('; ')} <button type="button" class="link" id="t9split">Take them apart</button></p>` : ''}</div></details>
      <p class="small neg" id="t9e" role="alert"></p><div class="actions"><button type="button" class="btn" id="t9x">Cancel</button><button class="btn primary">Save</button></div></form>`, card => {
      const f = card.querySelector('#t9f'), say = t => { card.querySelector('#t9e').textContent = t; }; wireTin(card, tt, p.tin); card.querySelector('#t9x').onclick = closeModal;
      const sp = card.querySelector('#t9split'); if (sp) sp.onclick = () => { const q = ensure(r); q.keys = q.keys.slice(0, 1); closeModal(); keep('Took apart the names of ' + q.label + ' for 1099 forms'); };
      f.onsubmit = e => {
        e.preventDefault(); const type = f.tt.value, tin = readTin(f, p.tin), held = val(f, 'held') ? Math.round(Number(val(f, 'held').replace(/[$,]/g, '')) * 100) : 0;
        if (tin && R.tinProblem(type, tin)) return say(R.tinProblem(type, tin) + '.');
        if (f.zip.value.trim() && !/^\d{5}(-?\d{4})?$/.test(val(f, 'zip'))) return say('A ZIP has 5 digits, or 9.');
        if (!(held >= 0) || isNaN(held)) return say('Type the tax held back like 120.00');
        if (tin && ((S().t99 || {}).people || []).some(x => x.id !== p.id && R.digits(x.tin) === tin)) return say('Someone else on your list already has this tax number. If it is the same person, open that one and join the names there.');
        const q = ensure(r); Object.assign(q, { name: val(f, 'name'), biz: val(f, 'biz'), cls: f.cls.value, tt: type, tin, street: addr(val(f, 'street')), city: val(f, 'city'), state: val(f, 'state'), zip: val(f, 'zip'), email: val(f, 'email'), lawyer: f.lawyer.checked });
        if (tin && !q.w9) q.w9 = today(); if (f.same && f.same.value) q.keys.push(f.same.value);
        const y = mark(q); ['kind', 'no'].forEach(k => { if (f[k].value) y[k] = f[k].value; else delete y[k]; }); if (held) y.held = held; else delete y.held;
        closeModal(); const miss = R.missing(q); keep('Changed the 1099 details of ' + q.label, miss.length && q.cls !== 'corp' && !y.no ? 'Saved. Still missing: ' + miss.join(', ') : 'Saved');
      };
      card.querySelector('[name=name]').focus();
    });
  }
  acts.t9Pays = b => pays(rowOf(b).id);
  function pays(id) {
    const r = find(id); if (!r) return; const list = r.g.pays.slice().sort((a, x) => a.date.localeCompare(x.date));
    modal(`<h2>${esc(r.label)}</h2><p class="muted small" style="margin-top:0">Ticked payments count. Card and payment-app payments don't: the card company reports those. Untick money that was only for goods or paid back.</p>
      <div class="table-wrap" style="max-height:52vh;overflow:auto"><table class="t9-pays"><tbody>${list.map(x => `<tr><td><input type="checkbox" class="check" data-t="${esc(x.id)}"${x.counts ? ' checked' : ''}${canEdit() ? '' : ' disabled'} aria-label="Count ${$$(x.cents)} of ${usDate(x.date)}"></td><td class="small">${usDate(x.date)}</td><td>${esc(x.name)}<div class="small muted">${esc(x.cat)} · ${esc(x.from)}${x.card ? ' · card or app' : ''}</div></td><td class="num">${$$(x.cents)}</td></tr>`).join('')}</tbody></table></div>
      <div class="actions"><span class="small" style="margin-right:auto">Counted: <b id="t9sum"></b></span><button class="btn" id="t9x">Cancel</button>${canEdit() ? '<button class="btn primary" id="t9ok">Save</button>' : ''}</div>`, card => {
      const boxes = [...card.querySelectorAll('[data-t]')], by = new Map(list.map(x => [x.id, x])), sum = () => { card.querySelector('#t9sum').textContent = $$(boxes.reduce((a, c) => a + (c.checked ? by.get(c.dataset.t).cents : 0), 0)); };
      sum(); boxes.forEach(c => { c.onchange = e => { e.stopPropagation(); sum(); }; }); card.querySelector('#t9x').onclick = closeModal;
      const go = card.querySelector('#t9ok'); if (go) go.onclick = () => { const { y } = book(); boxes.forEach(c => { const x = by.get(c.dataset.t); if (c.checked === x.counts) return; if (c.checked === !x.card) delete y.off[x.id]; else y.off[x.id] = c.checked ? 0 : 1; }); closeModal(); keep('Changed which payments to ' + r.label + ' count for the 1099', 'Saved'); };
    });
  }
  acts.t9Sent = b => { const r = rowOf(b), p = ensure(r), m = mark(p); m.sent = Object.assign({}, m.sent, { [r.kind]: { cents: r.cents, at: Date.now(), by: me() } }); keep('Marked the ' + R.KIND[r.kind].form + ' of ' + r.label + ' for ' + st.y + ' as sent', 'Marked as sent'); };
  acts.t9Unsent = b => { const r = rowOf(b), m = mark(ensure(r)); if (m.sent) { delete m.sent[r.kind]; if (!Object.keys(m.sent).length) delete m.sent; } keep('Marked the ' + R.KIND[r.kind].form + ' of ' + r.label + ' for ' + st.y + ' as not sent'); };

  acts.t9Unnamed = () => {
    const ids = new Set(data().unnamed.ids), list = S().txns.filter(t => ids.has(t.id)).sort((a, b) => a.amount - b.amount);
    modal(`<h2>Payments with no name</h2><p class="muted small" style="margin-top:0">Biggest first. Open one and type who it was paid to. The check picture or your checkbook shows it.</p><div class="table-wrap" style="max-height:52vh;overflow:auto"><table><tbody>${list.slice(0, 100).map(t => `<tr><td class="small">${usDate(t.date)}</td><td>${esc(t.payee)}<div class="small muted">${esc((t.memo || '').slice(0, 80))}</div></td><td class="num">${money(-t.amount)}</td><td>${canEdit() ? `<button class="btn sm" data-t="${esc(t.id)}">Add name</button>` : ''}</td></tr>`).join('')}</tbody></table></div>${list.length > 100 ? `<p class="small muted">and ${list.length - 100} smaller ones</p>` : ''}<div class="actions"><button class="btn" id="t9x">Close</button></div>`, card => {
      card.querySelector('#t9x').onclick = closeModal; card.querySelectorAll('[data-t]').forEach(x => { x.onclick = () => { const t = S().txns.find(y => y.id === x.dataset.t); if (t) L.txnModal(t); }; });
    });
  };
  // Someone paid from a category this page does not look at (supplies, say)
  acts.t9Add = () => {
    const have = new Set(data().rows.flatMap(r => r.person ? r.person.keys : [r.g.key])), sum = new Map();
    L.live().forEach(t => { if (t.date.slice(0, 4) !== st.y || t.amount >= 0) return; const k = R.keyOf(t.payee), a = acc(t.accountId), c = acc(t.categoryId); if (!k || have.has(k) || L.C.isBankWording(t.payee) || !a || a.type !== 'asset' || !c || c.type !== 'expense') return; const x = sum.get(k) || { k, n: R.clean(t.payee), c: 0 }; x.c -= R.cents(t.amount); sum.set(k, x); });
    const list = [...sum.values()].sort((a, b) => b.c - a.c).slice(0, 200);
    modal(`<h2>Add someone</h2><p class="muted small" style="margin-top:0">People and businesses you paid in ${st.y} from other categories.</p>${list.length ? `<label class="field">Name<select id="t9who">${opt([['', 'Choose…']].concat(list.map(x => [x.k, x.n + ' · ' + $$(x.c)])), '')}</select></label>` : '<p>Everybody you paid is on the page already. Not in the books yet? Add the payment on the Transactions page first.</p>'}<div class="actions"><button class="btn" id="t9x">Cancel</button>${list.length ? '<button class="btn primary" id="t9ok">Add</button>' : ''}</div>`, card => {
      card.querySelector('#t9x').onclick = closeModal; const go = card.querySelector('#t9ok');
      if (go) go.onclick = () => { const x = list.find(y => y.k === card.querySelector('#t9who').value); if (!x) return; book().x.people.push({ id: uid(), keys: [x.k], label: x.n }); closeModal(); keep('Added ' + x.n + ' to the 1099 list', 'Added'); };
    });
  };
  acts.t9Ask = () => {
    const co = (S().t99 || {}).co || {}, text = `Hi,\n\nWe need a W-9 form from you for our ${st.y} tax records. Please fill in the blank form here, sign it, and give it to us by hand or by mail:\n${W9}\n\nIt has your tax number on it, so please don't send it by regular e-mail or text.\n\nThank you,\n${co.name || S().company}`;
    modal(`<h2>Ask for a W-9</h2><p class="muted small" style="margin-top:0">Copy this and send it to each person. The link is the IRS's own blank form.</p><textarea id="t9t" rows="10" style="width:100%">${esc(text)}</textarea><div class="actions"><button class="btn" id="t9x">Close</button><button class="btn primary" id="t9c">Copy</button></div>`, card => { card.querySelector('#t9x').onclick = closeModal; card.querySelector('#t9c').onclick = () => copyText(card.querySelector('#t9t').value, 'Copied'); });
  };

  // ---------------- for whoever files ----------------
  const finished = () => { const co = (S().t99 || {}).co || {}, mc = R.missingCo(co); if (mc.length) { toast('First fill in your company: ' + mc.join(', ')); return null; } return { co, rows: data().need.filter(r => r.state !== 'w9' && !r.miss.length) }; };
  acts.t9Csv = () => { const f = finished(); if (f) L.downloadFile(String(S().company || 'company').replace(/[^\w ]+/g, '').trim() + ' 1099 list ' + st.y + ' PRIVATE.csv', R.csv(f.co, f.rows, st.y), 'text/csv'); };
  function sheetHtml(f) {
    const line = (a, b) => `<tr><th>${a}</th><td>${esc(b)}</td></tr>`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>1099 worksheets ${st.y}</title><style>body{font:14px/1.45 Arial,sans-serif;color:#000;margin:0}section{page-break-after:always;padding:24px}section:last-child{page-break-after:auto}h1{font-size:20px;margin:0}p{margin:4px 0 14px}table{border-collapse:collapse;width:100%;margin-bottom:16px}th,td{border:1px solid #888;padding:7px 10px;text-align:left;vertical-align:top}th{width:38%;background:#f2f2f2;font-weight:600}.w{border:2px solid #000;padding:8px 10px;font-weight:700}</style></head><body>${f.rows.map(r => { const p = r.person, k = R.KIND[r.kind]; return `<section><h1>${k.form} worksheet for ${st.y}</h1><p class="w">Worksheet only, not an official form. Do not mail it to the IRS or give it to the person as their copy.</p>
      <table>${line('Payer', f.co.name)}${line('Payer EIN', R.showTin(f.co.tt || 'EIN', f.co.tin))}${line('Payer address', f.co.street + ', ' + f.co.city + ', ' + f.co.state + ' ' + f.co.zip)}${line('Payer phone', f.co.phone)}</table>
      <table>${line('Recipient', p.name)}${p.biz ? line('Business name', p.biz) : ''}${line('Recipient ' + R.tinType(p), R.showTin(p.tt, p.tin))}${line('Recipient address', p.street + ', ' + p.city + ', ' + p.state + ' ' + p.zip)}</table>
      <table>${line('Box ' + k.box + ': ' + k.long, $$(r.cents))}${r.held ? line('Box 4: Federal income tax withheld', $$(r.held)) : ''}</table></section>`; }).join('')}</body></html>`;
  }
  acts.t9Print = () => {
    const f = finished(); if (!f) return; const old = $('#t9print'); if (old) old.remove();
    const i = document.createElement('iframe'); i.id = 't9print'; i.title = 'Worksheets to print'; i.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'; i.srcdoc = sheetHtml(f);
    i.onload = () => { try { i.contentWindow.focus(); i.contentWindow.print(); } catch (e) { toast('Could not open the print window.'); } }; document.body.appendChild(i);
  };
  window.ledger1099 = { sheetHtml: () => sheetHtml(finished()), data };   // for tests
})();
