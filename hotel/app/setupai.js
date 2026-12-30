// Hotel Desk: the set-up AI helpers (Dec 30 2026). Four ways to set a hotel up with less typing. The server side is
// cloud/src/hotel-setupread.js and hotel-setupsite.js (op setupChat, acts helpState / sheet / sheetRead / site / importHelp).
//
//   SetupAI.photo('rates')   a photo of the price list (rate sheet)        -> room types with their price a night (and a week, if printed)
//   SetupAI.photo('taxes')   a photo of a tax notice or an old receipt     -> tax names and percents
//   SetupAI.site()           the hotel's own website                       -> hotel name, address, phone, names of room types (never prices)
//   SetupAI.importHelp()     Setup > Import Data, with plain help          -> which column is which; what comes over and what does not
//   SetupAI.can.rates / .taxes / .site / .importHelp   false when this person cannot use it now (offline, no set-up right, a private hotel
//                            with the AI off, the AI PC not connected). Until the AI PC has answered once, the photo ones count as usable.
//                            The page hears document event "setupai" when that changes.
//
// The three that change set-up run inside the set-up chat window (setupchat.js): the same "Here is what I will do" card, the same
// Yes / Change something / No, the same Undo. Nothing here saves anything by itself. A photo is sent only after "Yes, send it" and is not kept.
// Loaded after setupchat.js and extra.js. Every button here uses data-sa="...".
'use strict';
const SA = { st: null, at: 0, key: '', asking: null, kind: 'rates', sheet: null, url: '', wait: 20000, imp: { key: '', help: null, loading: false, no: {}, asked: '', open: false, note: '' } };
// not offline, a login that may change Setup, and never the seller inside a private hotel (a support visit: the server refuses it too)
const saMay = () => typeof S !== 'undefined' && !!S && !!S.me && can('setup') && !(typeof offIsDown === 'function' && offIsDown()) && !(S.me.master && typeof pvPrivate === 'function' && pvPrivate());
const saBoss = () => saMay() && ['owner', 'manager'].includes(S.me.role);
const saKey = () => S && S.me ? S.config.name + '|' + S.me.email : '';
const saOwner = () => !!S && !!S.me && S.me.role === 'owner';
// may the AI be asked here, and is the AI PC connected? Asked at most once a minute.
function saState(force) {
  if (!saMay()) { SA.st = null; return Promise.resolve(null); }
  if (!force && SA.st && SA.key === saKey() && Date.now() - SA.at < 60000) return Promise.resolve(SA.st);
  if (SA.asking) return SA.asking;
  const key = saKey(), was = JSON.stringify(SA.key === key ? SA.st : null);
  SA.asking = (async () => {
    let st = null; try { const j = await api('/op', { op: 'setupChat', a: { act: 'helpState' } }); st = { ai: !!j.ai, private: !!j.private, pc: j.pc || 'off' }; } catch (e) { st = null; }
    SA.st = st; SA.at = Date.now(); SA.key = key; SA.asking = null;
    if (JSON.stringify(st) !== was) { try { document.dispatchEvent(new CustomEvent('setupai')); } catch (e) { /* an old browser: the page asks again when it is drawn */ } }
    return st;
  })();
  return SA.asking;
}
const saPhotoOk = () => { if (!saMay()) return false; if (!SA.asking && (SA.key !== saKey() || Date.now() - SA.at > 60000)) saState(); const st = SA.key === saKey() ? SA.st : null; return !st || (st.ai && st.pc !== 'off'); };
const saNo = () => toast(typeof offIsDown === 'function' && offIsDown() ? 'That needs the internet. Try again when you are back online.' : 'Only the owner, a manager, or a login the owner allowed to change Setup, can do that.', true);

/* ---------- the words ---------- */
const SA_T = {
  rates: { start: 'Send a photo of your price list (rate sheet). I copy the room types and their prices, then you check them. Nothing is saved until you press “Yes, do it”.', tip: 'Lay the sheet flat, in good light, and fill the photo with it.', btn: '📷 Take or choose a photo', consent: 'Send this photo to the AI computer to read the prices? It is not kept.', type: 'You can still type the prices, like “king is 79”.', what: 'I can read a photo of your price list and fill in the prices.' },
  taxes: { start: 'Send a photo of your tax notice, or of an old receipt that shows the tax percents. I copy the tax names and percents, then you check them. Nothing is saved until you press “Yes, do it”.', tip: 'On an old receipt, cover the guest’s name first if you can.', btn: '📷 Take or choose a photo', consent: 'Send this photo to the AI computer to read the taxes? It is not kept.', type: 'You can still type the taxes, like “6 percent state and 7 city”.', what: 'I can read a photo of your tax notice and fill in the taxes.' },
};
const SA_SITE = 'Type your hotel’s web address. I open that page and copy your hotel’s name, address, phone and the names of your room types. Nothing is saved until you press “Yes, do it”.';
const SA_SITE_NOTE = 'I never copy prices from a website: they are often old or wrong.';

/* ---------- 1 and 2: a photo of a price list or of a tax notice ---------- */
async function saOpenChat() { SC.visit = null; await scOpen(); return !!$('#scBox'); }
async function saPhoto(kind) {
  kind = kind === 'taxes' ? 'taxes' : 'rates'; const T = SA_T[kind];
  if (!saMay()) return saNo();
  if (!(await saOpenChat())) return;
  SC.items.push({ me: kind === 'taxes' ? '📷 Photo of my tax notice' : '📷 Photo of my price list' });   // what was chosen; the window also scrolls to it
  const st = await saState(true);
  if (!st) scSay('I could not reach Hotel Desk just now. Check the internet and try again.', { bad: true });
  else if (!st.ai) scSay(T.what + ' For that the AI has to be on. Your hotel is private, so only ' + (saOwner() ? 'you can turn it on: press the button, switch on “Use the AI features”, close that window and come back here.' : 'the owner can turn it on, in “Who can see my hotel”.') + ' ' + T.type, { aiOff: saOwner() });
  else if (st.pc === 'off') scSay('The AI PC is not connected right now, so I cannot read a photo. ' + T.type + ' Or try the photo again in a few minutes.', { bad: true });
  else scSay(T.start, { sa: 'photo:' + kind, note: T.tip });
  scDraw();
}
function saChoose(kind) {
  SA.kind = kind === 'taxes' ? 'taxes' : 'rates';
  let f = $('#saFile'); if (!f) { f = document.createElement('input'); f.type = 'file'; f.id = 'saFile'; f.accept = 'image/*'; f.hidden = true; document.body.appendChild(f); }
  f.value = ''; f.click();
}
async function saPicked(file) {
  if (!file || SC.busy || !$('#scBox')) return; const kind = SA.kind; SC.items.push({ me: '📷 My photo' });
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    SA.sheet = { kind, img: () => scCrop(bmp, 0, bmp.height, scSlant(bmp, bmp.height * 0.25, bmp.height * 0.5)), picks: {}, list: '', pick: null, sent: false };
    scSay(SA_T[kind].consent, { sa: 'consent', sheet: SA.sheet });
  } catch (e) { scSay('I could not open that picture. Take a normal photo (JPEG).', { bad: true, sa: 'photo:' + kind }); }
  scDraw();
}
const saRead = sh => scOp({ act: 'sheetRead', kind: sh.kind, list: sh.list, picks: sh.picks, changes: SC.changes, answers: SC.answers });
async function saSend(yes) {
  const sh = SA.sheet; if (!sh || sh.sent || SC.busy) return; SC.items.push({ me: yes ? 'Yes, send it' : 'No' });
  if (!yes) { SA.sheet = null; scSay('OK, the photo was not sent.'); return scDraw(); }
  sh.sent = true;
  await scWork(async () => {
    const say = t => { SC.doing = t; scDraw(); }, again = { bad: true, sa: 'photo:' + sh.kind };
    say('Reading your photo… This can take a minute or two.');
    const image = sh.img(); let r;
    for (let waits = 0, tries = 0; ;) {
      try { r = await scOp({ act: 'sheet', kind: sh.kind, image, consent: true }); } catch (e) { if (e.status !== 502) { SA.sheet = null; throw e; } r = { failed: 'I could not read the photo right now. Send it again in a minute, or type it.' }; }
      if (!r.failed) break;
      if (r.busy && waits++ < 3) { say('The AI PC is busy with other work. Waiting a little, then I try again…'); await scWait(SA.wait); say('Reading your photo…'); continue; }
      if (r.off || r.busy || ++tries >= 2) { SA.sheet = null; return scSay(r.failed, r.off ? { bad: true } : again); }
    }
    if (r.cut) scSay('The photo could not be read to the end. Check that nothing is missing.', { bad: true });
    sh.list = r.lines || '';
    saShow(await saRead(sh));
  });
  SC.doing = '';
}
// what came back: a question about one tax, or the lines that could not be read and then the set-up chat's own card
function saShow(j) {
  const sh = SA.sheet;
  if (j.pick && sh) { sh.pick = j.pick; return scSay(j.pick.text, { sa: 'pick', pick: j.pick }); }
  if ((j.could || []).length) SC.items.push({ bot: 'I could not read:', bad: true, sa: 'could', could: j.could, note: 'I left these out. You can type them yourself.' });
  if (j.check && j.card && j.card.lines.some(l => l.k !== 'same')) j.card.problems = [...(j.card.problems || []), j.check];   // "You are responsible for the right tax." on the card itself (shown only; the server makes its own card again at Yes)
  scShow(j);
}
async function saPick(i) {
  const sh = SA.sheet; if (!sh || !sh.pick || SC.busy) return; const b = sh.pick.buttons[i]; if (!b) return;
  SC.items.push({ me: b }); sh.picks[sh.pick.key] = b === 'Leave it out' ? '-' : b; sh.pick = null;
  await scWork(async () => saShow(await saRead(sh)));
}

/* ---------- 4: copy from the hotel's website ---------- */
async function saSite() {
  if (!saMay()) return saNo();
  if (!(await saOpenChat())) return;
  SC.items.push({ me: '🌐 Copy from my website' });
  scSay(SA_SITE, { sa: 'site', note: SA_SITE_NOTE }); scDraw();
  const q = $('#saUrl'); if (q && !matchMedia('(pointer: coarse)').matches) q.focus();
}
async function saSiteGo() {
  const url = String((($('#saUrl') || {}).value) || SA.url || '').trim();
  if (!url) return toast('Type your web address first, like www.yourhotel.com', true);
  if (SC.busy) return; SC.items.push({ me: url }); SA.url = '';
  await scWork(async () => {
    SC.doing = 'Reading your website… This can take a little while.'; scDraw();
    let j; try { j = await scOp({ act: 'site', url, changes: SC.changes, answers: SC.answers }); } catch (e) { if (e.status === 401) throw e; return scSay(e.status === 502 ? 'I could not read that website right now. Try again in a minute, or type it instead.' : e.message, { bad: true, sa: 'site' }); }
    if (j.failed) return scSay(j.failed, { bad: true, sa: 'site' });
    saShow(j);
  });
  SC.doing = '';
}

/* ---------- "More ways": the four helpers, from inside the set-up chat ---------- */
const saFoot = () => saMay() ? ' <button type="button" class="btn sm" data-sa="more">✨ More ways</button>' : '';
function saMore() { if (SC.busy) return; scSay('Other ways to fill it in. Nothing is saved until you press “Yes, do it”.', { sa: 'more' }); scDraw(); }

/* ---------- what the set-up chat draws for us (scItem calls this for an item with .sa) ---------- */
function saItem(it, last) {
  const a = String(it.sa), btn = (act, text, more) => `<button type="button" class="btn blue" data-sa="${act}"${more || ''}>${text}</button>`;
  if (a === 'could') return `<ul>${it.could.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  if (!last) return '';
  if (a.startsWith('step:')) {   // the chat's own question: one more way to answer it
    if (!saMay()) return '';
    const k = a.slice(5), b = k === 'prices' ? btn('photo', '📷 Send a photo of your price list', ' data-k="rates"') : k === 'taxes' ? btn('photo', '📷 Send a photo of your tax notice', ' data-k="taxes"') : k === 'address' ? btn('site', '🌐 Copy it from my website') : '';
    return b ? `<div class="scbtns">${b}</div>` : '';
  }
  if (a === 'more') return `<div class="scbtns samore">${btn('photo', '📷 Photo of my price list', ' data-k="rates"')}${btn('photo', '📷 Photo of my tax notice', ' data-k="taxes"')}${btn('site', '🌐 Copy from my website')}${saBoss() ? btn('import', '📂 Bring over my old system') : ''}</div>`;
  if (a.startsWith('photo:')) return `<div class="scbtns">${btn('choose', SA_T[a.slice(6)].btn, ` data-k="${a.slice(6)}"`)}</div>`;
  if (a === 'consent') return it.sheet === SA.sheet && SA.sheet && !SA.sheet.sent ? `<div class="scbtns">${btn('send', 'Yes, send it')}<button type="button" class="btn" data-sa="nosend">No</button></div>` : '';
  if (a === 'pick') return SA.sheet && it.pick === SA.sheet.pick ? `<div class="scbtns">${it.pick.buttons.map((b, i) => `<button type="button" class="btn ${b === 'Leave it out' ? '' : 'blue'}" data-sa="pick" data-i="${i}">${esc(b)}</button>`).join('')}</div>` : '';
  if (a === 'site') return `<div class="saurl"><input type="url" id="saUrl" inputmode="url" autocapitalize="off" autocomplete="url" spellcheck="false" maxlength="300" placeholder="www.yourhotel.com" aria-label="Your hotel’s web address" value="${esc(SA.url)}">${btn('siteGo', 'Read my website')}</div>`;
  return '';
}

/* ---------- 3: bring over the old system (the Import Data wizard, with help) ---------- */
async function saImport() {
  if (!saMay()) return saNo();
  if (!saBoss()) return toast('Only the owner or a manager can import data.', true);
  const b = $('#scBox'); if (b) scClose();
  if (view.name === 'setup' && typeof sdLeave === 'function' && !(await sdLeave())) return;
  SA.imp.open = true; X.imp = null; X.keepUntil = 0; view.name = 'setup'; view.setup = 'import'; if (typeof SD !== 'undefined') SD = null; render();
}
const SA_KIND = { guests: ['guest', 'guests'], reservations: ['future reservation', 'future reservations'], companies: ['company', 'companies'] };
const saQ = s => '“' + esc(s) + '”';
// what one column holds, as a shape only ("date like 2026-01-05"): the values themselves never leave this page for the AI
function saShape(vals) {
  const one = v => {
    v = String(v == null ? '' : v).trim(); if (!v) return 'empty';
    if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) return 'e-mail address';
    if (/^\d{4}-\d{1,2}-\d{1,2}/.test(v) || /^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(v) || /^\d{1,2}[ -][A-Za-z]{3,9}[ -]\d{2,4}$/.test(v) || /^[A-Za-z]{3,9}\.? \d{1,2},? \d{4}$/.test(v)) return 'date like 2026-01-05';
    if (/^\+?[\d() .-]{7,22}$/.test(v) && v.replace(/\D/g, '').length >= 7 && /[() .+-]/.test(v)) return 'phone number';
    if (/^\$\s?-?[\d,]+(\.\d{1,2})?$/.test(v) || /^-?[\d,]+\.\d{2}$/.test(v)) return 'money';
    if (/^-?\d+$/.test(v)) return 'number';
    return /^[A-Za-z'’-]+$/.test(v) ? 'word' : 'text';
  };
  const l = [...new Set(vals.map(one).filter(x => x !== 'empty'))];
  return !l.length ? 'empty' : l.length === 1 ? l[0] : l.every(x => x === 'number' || x === 'money') ? 'money' : 'text';
}
const saShapes = I => I.headers.map((h, i) => saShape((I.sample || []).map(r => (r || [])[i])));
const saImpKey = I => JSON.stringify([I.kind, I.file, I.rows, I.headers.length, I.map]), saImpFile = I => JSON.stringify([I.kind, I.file, I.rows, I.headers.join('|')]);
function saImpGuide(open) {
  return `<details class="sabox" id="saGuide"${open ? ' open' : ''}><summary><b>How do I get my list out of the old system?</b></summary>
    <ol><li>In your old system, open the list you want: guests, future reservations (arrivals) or companies.</li><li>Look for a button named “Export”, “Download”, “Save as” or “Excel / CSV”. It is often at the top of a report.</li><li>If it asks for a file type, pick “CSV”. Save the file where you can find it, like the Desktop.</li><li>Come back here and choose that file.</li></ol>
    <p><b>I have an Excel file (.xlsx or .xls)</b></p><ol><li>Open the file in Excel.</li><li>Click “File”, then “Save As”.</li><li>Under the file name, pick “CSV (Comma delimited) (*.csv)” and click “Save”.</li><li>Choose that new file here. In Google Sheets it is “File”, “Download”, “Comma Separated Values (.csv)”.</li></ol>
    <p><b>My old system only prints, or makes a PDF</b></p><p>A printout or a PDF cannot be brought over. Ask the old system’s support for an “export” of your guests and future reservations, or type those few in by hand.</p>
    <p class="hint">Set up your room types and rooms first: a reservation that comes over needs a room type this hotel knows.</p></details>`;
}
function saImpSummary(I) {
  const p = I.pre, fields = I.info.fields[I.kind], on = fields.filter(f => I.map[f.k] >= 0), used = new Set(on.map(f => I.map[f.k])), off = I.headers.filter((h, i) => h && !used.has(i)), K = SA_KIND[I.kind];
  const yes = [`<li><b>${p.ok}</b> ${p.ok === 1 ? K[0] : K[1]}, with: ${on.map(f => esc(f.label)).join(', ')}.</li>`,
    I.kind === 'reservations' ? '<li>Each one keeps the old system’s number as “Old confirmation #”, so you can still find it by that number.</li>' : I.kind === 'guests' ? '<li>They become guest profiles. You find them with the Find box and can start a new reservation from one.</li>' : '<li>They can be picked on reservations.</li>'];
  const no = [p.skipped || p.errors ? `<li>${[p.skipped ? p.skipped + (p.skipped === 1 ? ' row that is skipped' : ' rows that are skipped') : '', p.errors ? p.errors + (p.errors === 1 ? ' row with a problem' : ' rows with a problem') : ''].filter(Boolean).join(' and ')} (listed on this page).</li>` : '',
    off.length ? `<li>${off.length === 1 ? 'This column' : 'These columns'} of your file, because ${off.length === 1 ? 'it is' : 'they are'} not matched: ${off.slice(0, 12).map(saQ).join(', ')}${off.length > 12 ? ' and ' + (off.length - 12) + ' more' : ''}.</li>` : '',
    I.kind === 'reservations' ? '<li>Room numbers. A reservation comes over with its room type; you give it a room later, as with any reservation.</li><li>Guests who are in the hotel now, and stays that are over. Check in the guests who are in the hotel by hand.</li><li>Payments, deposits and balances. Enter a deposit by hand on the reservation.</li>' : '',
    I.kind === 'guests' ? '<li>Past stays, points and balances of a guest.</li>' : '', I.kind === 'companies' ? '<li>What a company owes, and its old invoices.</li>' : '',
    '<li>Card numbers. Hotel Desk never keeps them.</li>'].filter(Boolean);
  return `<div class="sabox" id="saSum"><b>What will come over</b><ul>${yes.join('')}</ul><b>What will not come over</b><ul>${no.join('')}</ul><p class="hint">Nothing is saved until you press the Import button. “Undo this import” takes it back.</p></div>`;
}
function saImpBox() {
  const I = X.imp, box = $('#saImp'); if (!I || !box) return; const h = SA.imp.help, fields = I.info.fields[I.kind];
  if (!h) { box.innerHTML = SA.imp.loading ? '<span class="hint">Looking at your columns…</span>' : ''; return; }
  const live = s => I.map[s.field] < 0 && !Object.values(I.map).includes(s.col) && !SA.imp.no[s.field + '|' + s.col];
  const sug = h.suggest.filter(live), left = I.headers.filter((x, i) => x && !Object.values(I.map).includes(i)), need = fields.filter(f => f.need && I.map[f.k] < 0 && !(f.k === 'last' && I.map.name >= 0));
  const parts = [];
  for (const d of h.doubt.filter(d => I.map[d.field] === d.col)) parts.push(`<div class="ainote">Check ${saQ(d.head)}: it is matched to “${esc(d.label)}”, but its values look like ${esc(d.shape === 'text' || d.shape === 'word' ? 'plain words' : d.shape === 'empty' ? 'nothing' : 'a ' + d.shape.replace(/ like .*/, ''))}.</div>`);
  for (const s of sug) parts.push(`<div class="sasug"><span>${s.by === 'ai' ? 'The AI suggests: your' : 'Your'} column ${saQ(s.head)} looks like our “<b>${esc(s.label)}</b>”.</span><span><button type="button" class="btn sm blue" data-sa="impUse" data-f="${esc(s.field)}" data-c="${s.col}">Use this</button> <button type="button" class="btn sm" data-sa="impNo" data-f="${esc(s.field)}" data-c="${s.col}">No</button></span></div>`);
  if (need.length) parts.push(`<p>Still needed: ${need.map(f => '“' + esc(f.label) + '”').join(', ')}. Pick the column for ${need.length === 1 ? 'it' : 'each'} in the table above, or use a suggestion.</p>`);
  if (left.length) parts.push(`<p>${left.length === 1 ? 'One column of your file is' : left.length + ' columns of your file are'} not matched: ${left.slice(0, 14).map(saQ).join(', ')}${left.length > 14 ? ' and more' : ''}. A column you do not need can stay that way: it is just not brought over.</p>`);
  const canAsk = h.canAsk && left.length && fields.some(f => I.map[f.k] < 0);
  if (SA.imp.note) parts.push(`<div class="ainote">${esc(SA.imp.note)}</div>`);
  if (canAsk && SA.imp.asked !== saImpKey(I)) parts.push(`<div class="saask"><button type="button" class="btn blue" data-sa="impAsk"${SA.imp.loading ? ' disabled' : ''}>${SA.imp.loading ? 'Asking the AI…' : '✨ Ask the AI to suggest a match'}</button><span class="hint">Only the column names go to the AI computer. Your guests’ names, phones and e-mails are never sent.</span></div>`);
  else if (left.length && h.noHeads) parts.push('<p class="hint">The first line of your file does not look like column names, so the AI is not asked about it. Put a line with a name for each column at the top of the file, and choose the file again.</p>');
  else if (left.length && h.aiOff) parts.push('<p class="hint">The AI could suggest a match, but it is off: this hotel is private. The owner can turn it on in “Who can see my hotel”. You can always match the columns yourself.</p>');
  box.innerHTML = parts.length ? '<b>Help with matching</b>' + parts.join('') : '<b>Help with matching</b><p>Every column is matched. Check the table, then press “Check the file”.</p>';
}
async function saImpLoad(ask) {
  const I = X.imp; if (!I || I.step !== 2) return; const key = saImpKey(I);
  if (!ask && SA.imp.key === key && SA.imp.help) return saImpBox();
  if (SA.imp.loading) return; SA.imp.loading = true; if (ask) SA.imp.note = ''; saImpBox();
  let j = null, note = '';
  try { j = await api('/op', { op: 'setupChat', a: { act: 'importHelp', kind: I.kind, headers: I.headers, shapes: saShapes(I), map: I.map, ...(ask ? { ask: true } : {}) } }); } catch (e) { note = ask ? e.message : ''; }
  SA.imp.loading = false; if (X.imp !== I) return;
  if (j) { const old = SA.imp.file === saImpFile(I) && SA.imp.help ? SA.imp.help.suggest.filter(s => s.by === 'ai') : [];   /* what the AI suggested for this file stays while the person works through the columns */ SA.imp.help = { ...j, suggest: [...j.suggest, ...old.filter(o => !j.suggest.some(s => s.field === o.field || s.col === o.col))] }; SA.imp.key = key; SA.imp.file = saImpFile(I); }
  if (ask) { SA.imp.asked = key; note = j ? (j.failed || (j.suggest.some(s => s.by === 'ai') ? '' : 'The AI found no match it is sure of. Match the columns yourself, or leave them out.')) : note; }
  SA.imp.note = note; saImpBox();
}
// extra.js calls this after it has drawn a step of the wizard
function saImpAfter() {
  const I = X.imp, box = $('#xBox'); if (!I || !box || !saMay()) return; const card = box.querySelector('.card'); if (!card) return;
  if (I.step === 1) { card.insertAdjacentHTML('beforeend', saImpGuide(SA.imp.open)); return; }
  SA.imp.open = false;
  const bars = card.querySelectorAll('.bar'), bar = bars[bars.length - 1]; if (!bar) return;
  if (I.step === 2) { if (SA.imp.key !== saImpKey(I)) { SA.imp.note = ''; } bar.insertAdjacentHTML('beforebegin', '<div class="sabox" id="saImp" aria-live="polite"></div>'); saImpLoad(); }
  else if (I.step === 3 && I.pre) bar.insertAdjacentHTML('beforebegin', saImpSummary(I));
}

/* ---------- buttons ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-sa]'); if (!el) return; e.preventDefault(); const a = el.dataset.sa;
  if (a === 'more') return saMore();
  if (a === 'photo') return run(() => saPhoto(el.dataset.k));
  if (a === 'choose') return saChoose(el.dataset.k);
  if (a === 'send' || a === 'nosend') return run(() => saSend(a === 'send'));
  if (a === 'pick') return run(() => saPick(+el.dataset.i));
  if (a === 'site') return run(saSite);
  if (a === 'siteGo') return run(saSiteGo);
  if (a === 'import') return run(saImport);
  const I = typeof X !== 'undefined' ? X.imp : null; if (!I) return;
  if (a === 'impUse') { xImpOpts(); const f = el.dataset.f, c = +el.dataset.c; if (I.info.fields[I.kind].some(x => x.k === f) && c >= 0 && c < I.headers.length) I.map[f] = c; return xImpDraw(); }
  if (a === 'impNo') { SA.imp.no[el.dataset.f + '|' + el.dataset.c] = true; return saImpBox(); }
  if (a === 'impAsk') { xImpOpts(); return run(() => saImpLoad(true)); }
});
document.addEventListener('input', e => { if (e.target && e.target.id === 'saUrl') SA.url = e.target.value; });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.target && e.target.id === 'saUrl') { e.preventDefault(); run(saSiteGo); } });
document.addEventListener('change', e => {
  const el = e.target; if (!el) return;
  if (el.id === 'saFile' && el.files && el.files[0]) return saPicked(el.files[0]);
  if (el.dataset && el.dataset.xmap !== undefined && typeof X !== 'undefined' && X.imp && X.imp.step === 2) { xImpOpts(); saImpLoad(); }
});
// An Excel file or a PDF picked in the Import wizard: said in plain words before the wizard tries to read it as text.
document.addEventListener('change', e => {
  const el = e.target; if (!el || !el.dataset || el.dataset.xchange !== 'impFile' || !el.files || !el.files[0]) return;
  const name = String(el.files[0].name || ''), excel = /\.(xlsx|xlsm|xlsb|xls|ods|numbers)$/i.test(name), pdf = /\.pdf$/i.test(name); if (!excel && !pdf) return;
  e.stopImmediatePropagation(); el.value = '';
  const er = $('#xi_err'); if (er) er.textContent = pdf ? 'That is a PDF. A PDF cannot be brought over. Ask your old system for an “export” as CSV or Excel. The steps are below.' : 'That is an Excel file. Hotel Desk reads CSV files. Open it in Excel, click “File”, then “Save As”, pick “CSV (Comma delimited)”, and choose that new file here. The steps are below.';
  const g = $('#saGuide'); if (g) g.open = true;
}, true);

window.SetupAI = { can: { get rates() { return saPhotoOk(); }, get taxes() { return saPhotoOk(); }, get site() { return saMay(); }, get importHelp() { return saBoss(); } }, photo: kind => run(() => saPhoto(kind)), site: () => run(saSite), importHelp: () => run(saImport) };

(function () {
  const s = document.createElement('style');
  s.textContent = '.sabox{background:#f4f8ff;border:1px solid #c6d4ea;border-radius:12px;padding:12px 14px;margin:14px 0;line-height:1.45}.sabox ul,.sabox ol{margin:6px 0 10px;padding-left:22px}.sabox li{margin:3px 0}.sabox p{margin:8px 0}.sabox summary{cursor:pointer;min-height:28px}'
    + '.sasug{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:#fff;border:1px solid #dbe4f3;border-radius:10px;padding:8px 10px;margin:8px 0}.sasug .btn{min-height:36px}.saask{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px}.saask .btn{min-height:40px}.saask .hint{flex:1;min-width:200px}'
    + '.saurl{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}#scPhoto{display:flex;gap:8px;flex-wrap:wrap}.samore{flex-direction:column;align-items:stretch}.samore .btn{text-align:left}#modal .saurl input{flex:1;min-width:180px;height:44px;border-radius:12px;padding:8px 12px;margin:0;font-size:16px}.saurl .btn{min-height:44px}';
  document.head.appendChild(s);
})();
