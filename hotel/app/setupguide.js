// Hotel Desk: the set-up guide "from 0 to 100 percent" (owner, Dec 30 2026). Loaded after privacy.js.
//   - The Home card (computer and the simple phone Home) and the guide page (a white pop-up) for the owner, managers and a login
//     that may change Setup, in EVERY new hotel, until it reaches 100% or is hidden. Help and Hotel Configuration bring it back.
//   - Nothing is worked out here: the steps, the words and the percent come from the server (op setupGuide,
//     cloud/src/hotel-setupguide.js), the same answer for the card, the page and the tests.
//   - "Easy way" buttons open what already exists: the set-up chat at that question (scOpen) or the Ask box. "Do it myself" opens the
//     normal Setup page. The extra buttons of window.SetupAI (photo of a price list ...) show only when it says it can.
//   - A private hotel: the master never gets the card or the page (the server refuses him), and passwords are never typed here.
// Every button uses data-sg="...". Needs the internet.
'use strict';
const SG = { g: null, for: '', at: 0, busy: false, open: '', tz: false, more: null, err: '', off: false, resume: false, away: false, done: false };
const sgKey = () => (S && S.me ? S.config.name + '|' + S.me.email : '');
const sgDown = () => typeof offIsDown === 'function' && offIsDown();
// who gets it: people who may change Setup; never housekeeping, the kiosk, or the master inside a private hotel
const sgMay = () => !!S && !!S.me && can('setup') && !(typeof isHkRole === 'function' && isHkRole()) && !(typeof kiOn === 'function' && kiOn()) && !(S.me.master && typeof pvPrivate === 'function' && pvPrivate());
const sgAI = k => { try { return !!(window.SetupAI && window.SetupAI.can && window.SetupAI.can[k]); } catch (e) { return false; } };
const sgPlain = e => e && e.offline ? 'No internet connection. The set-up guide needs the internet. Nothing was changed.' : (e && e.message) || 'That did not work. Try again.';
const sgPhone = () => (typeof phOn === 'function' && phOn()) || (() => { try { return matchMedia('(max-width:700px)').matches; } catch (e) { return false; } })();

async function sgLoad(force) {
  if (!sgMay()) { SG.g = null; return null; }
  const key = sgKey(); if (SG.for !== key) { SG.g = null; SG.for = key; SG.at = 0; SG.open = ''; SG.more = null; SG.done = false; }
  if (!force && Date.now() - SG.at < 20000) return SG.g;
  if (SG.loading) return SG.g; SG.loading = true; SG.at = Date.now();
  try { const r = await op('setupGuide', { act: 'get' }); if (sgKey() !== key) return null; const was = sgSig(SG.g); SG.g = r.guide; SG.off = false; SG.err = ''; if ($('#sgBox')) sgDraw(); else if (sgSig(SG.g) !== was) sgPaint(); }
  catch (e) { SG.off = !!e.offline; if (!e.offline) SG.g = null; SG.err = sgPlain(e); if ($('#sgBox')) sgDraw(); }
  SG.loading = false; return SG.g;
}
// what the Home card shows (not the clock in the words): Home is only drawn again when this changes, so nobody loses what they are typing
const sgSig = g => g ? JSON.stringify([g.pct, g.card, g.next, g.hidden, g.steps.map(s => s.done)]) : '';
// after anything changed: the card on Home and the open page
function sgPaint() { if ($('#sgBox')) sgDraw(); else if (S && (view.name === 'home' || view.name === 'setup') && !$('#modal').innerHTML.trim()) render(); }

/* ---------- the Home card ---------- */
function sgCard() {
  if (!sgMay()) return '';
  if (SG.for !== sgKey() || Date.now() - SG.at > 20000) sgLoad();
  const g = SG.for === sgKey() ? SG.g : null; if (!g || !g.card) return '';
  const nx = g.steps.find(s => s.id === g.next) || g.steps[g.steps.length - 1];
  return `<section class="card sgcard" aria-label="Set up your hotel"><div class="sghead"><b>Set up your hotel</b><span class="sgpct">${g.pct}%</span></div>
    ${sgBar(g)}<div class="sgdots">${g.steps.map(s => `<span class="sgdot${s.done ? ' done' : ''}${s.id === g.next ? ' next' : ''}"><i role="img" aria-label="${s.done ? 'Done' : 'Not done yet'}">${s.done ? '✓' : s.n}</i><span>${esc(s.title)}</span></span>`).join('')}</div>
    <div class="sgnext"><span class="sgnw"><small>Step ${g.stepNo} of ${g.total}</small><b>${esc(nx.title)}</b><span class="hint">${esc(nx.why)}</span></span><button type="button" class="btn blue sgbig" data-sg="open">${g.pct ? 'Continue' : 'Start'}</button></div>
    <div class="sgfoot"><button type="button" class="sglink sghelp" data-as="help" data-id="setupguide">❓ Help</button><button type="button" class="sglink" data-sg="hide">Hide this</button><span class="hint">You can bring it back from Help.</span></div></section>`;
}
const sgBar = g => `<div class="sgbar" role="progressbar" aria-label="Set-up done" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${g.pct}"><i style="width:${g.pct}%"></i></div>`;
// Hotel Configuration (People column) and the Help box: the way back to the guide, also when it is hidden or at 100%
const sgSetupLink = () => sgMay() ? '<a href="#" data-sg="open">Set-up guide (0 to 100%)</a>' : '';
const sgHelpBtn = () => sgMay() ? '<button type="button" class="btn hlpbig" data-sg="open">🧭 Set-up guide: finish setting up your hotel</button>' : '';

// The end of the set-up chat ("Your hotel is ready"): a private hotel that is not live yet is not offered a Walk-In there, because the first
// reservation or check-in makes it live for good and ends set-up help. The practice reservation, with that warning, is in the guide's last step.
const sgChatEnd = () => typeof pvPrivate === 'function' && pvPrivate() && PV.h.setup && !PV.h.setup.live && sgMay()
  ? '<div class="scbtns"><button type="button" class="btn blue" data-sg="open" data-id="final">Back to the set-up guide</button></div><p class="hint">Your first reservation makes the hotel live and ends set-up help. The guide’s last step has a practice reservation.</p>' : '';

/* ---------- the guide page ---------- */
async function sgOpen(step) {
  if (!sgMay()) return;
  if (typeof asClose === 'function') asClose();
  if (view.name === 'setup' && typeof sdLeave === 'function' && !(await sdLeave())) return;   // words typed in a Setup table are saved or dropped first
  SG.resume = false; SG.away = false; sgPill();
  $('#modal').innerHTML = '<div class="mback" id="sgBox"><div class="mbox sgbox" role="dialog" aria-label="Set-up guide"><div id="sgBody"><p class="hint">One moment…</p></div></div></div>';
  if (step) SG.open = step;
  sgDraw(); await sgLoad(true);
  if (SG.g && !step && !SG.g.steps.some(s => s.id === SG.open && !s.done)) SG.open = SG.g.next;
  sgDraw();
}
function sgClose() { const b = $('#sgBox'); if (b) b.remove(); SG.at = 0; render(); }
const sgBtn = (label, act, extra, cls) => `<button type="button" class="btn ${cls || ''} sgbig" data-sg="${act}"${extra || ''}>${label}</button>`;
const SG_HOW = { property: 'property', rooms: 'rooms-add', types: 'roomtypes', taxes: 'taxes', codes: 'codes' };   // the Help topic of each Setup page
const sgSelf = (label, tab) => `<span class="sgselfs"><a href="#" class="sgself" data-sg="self" data-tab="${tab}">${label}</a><a href="#" class="sgself sghow" role="button" data-as="help" data-id="${SG_HOW[tab]}">How?</a></span>`;

// what one open step shows: the easy way first, then "do it myself"
function sgStepBody(g, s) {
  const id = s.id, chat = typeof scMay === 'function' && scMay(), self = sgPhone() ? ' (opens the full screens)' : '';
  let h = `<p class="sgwhy">${esc(s.why)}</p><p class="sgnow${s.done ? ' ok' : ''}">${esc(s.detail)}</p><div class="sgbtns">`;
  if (id === 'hotel') h += (chat ? sgBtn('💬 Tell the chat my address and phone', 'chat', ' data-step="address"', 'blue') : '') + (sgAI('site') ? sgBtn('🌐 Copy from your hotel’s website', 'ai', ' data-k="site"') : '') + '</div>' + sgSelf('Type it myself on the Property page' + self, 'property');
  else if (id === 'times') {
    h += sgBtn(s.done ? '✓ You said this looks right' : 'Yes, this looks right', 'mark', ' data-key="times"' + (s.done ? ' disabled' : ''), s.done ? '' : 'green') + sgBtn('Change the time zone', 'tzopen') + '</div>';
    if (SG.tz) h += `<div class="sgtz">${g.tzBlock ? `<p class="sgwarn">${esc(g.tzBlock)}</p>` : `<label for="sgTz">New time zone</label><select id="sgTz">${g.zones.map(z => `<option value="${esc(z.id)}"${z.id === g.tz ? ' selected' : ''}>${esc(z.name)}</option>`).join('')}</select>${sgBtn('Change the time zone now', 'tz', '', 'blue')}<p class="hint">The night audit and the hotel’s day go by this clock. It can only be changed while no guest is checked in.</p>`}</div>`;
    h += sgSelf('Change the check-in or check-out time on the Property page' + self, 'property');
  } else if (id === 'rooms') h += (g.askRooms ? sgBtn('Yes, these rooms are right', 'mark', ' data-key="rooms"', 'green') : '') + (chat ? sgBtn(g.askRooms ? '💬 Change my rooms by chat' : '💬 Set up my rooms by chat', 'chat', ' data-step="rooms"', g.askRooms ? '' : 'blue') : '') + '</div>' + (g.askRooms ? sgTplRooms(g) : '') + '<p class="hint">Say it like “101 to 110 king, 111 to 120 two queens”, or send a photo of your room list.</p>' + sgSelf('Add them myself on the Rooms page' + self, 'rooms');
  else if (id === 'prices') {
    const sample = g.priceTypes.some(t => t.sample), ready = g.steps[2].done && g.priceTypes.every(t => t.rate > 0);
    h += (sample && ready ? sgBtn('Yes, these prices are right', 'mark', ' data-key="prices"', 'green') : '') + (chat && g.steps[2].done ? sgBtn('💬 Tell the chat my prices', 'chat', ' data-step="prices"', sample && ready ? '' : 'blue') : '') + (sgAI('rates') ? sgBtn('📷 Take a photo of your price list', 'ai', ' data-k="rates"') : '') + '</div>' + sgSelf('Type them myself on the Room Types and Rates page' + self, 'types');
  } else if (id === 'taxes') h += (g.askTaxes ? sgBtn('Yes, these taxes are right', 'mark', ' data-key="taxes"', 'green') : '') + (chat ? sgBtn('💬 Tell the chat my taxes', 'chat', ' data-step="taxes"', g.askTaxes ? '' : 'blue') : '') + (sgAI('taxes') ? sgBtn('📷 Take a photo of a tax notice or receipt', 'ai', ' data-k="taxes"') : '') + (s.done ? (g.noTax ? sgBtn('We do charge tax (take “no tax” back)', 'mark', ' data-key="noTax" data-off="1"') : '') : g.askTaxes ? '' : sgBtn('We charge no tax', 'mark', ' data-key="noTax"')) + '</div>' + (g.askTaxes ? '<p class="sgtpl">These taxes came ready-made with your hotel. Check each percent against your tax notice. You are responsible for the right tax.</p>' : '') + '<p class="hint">Not sure of your percent? It is on your tax notice, or ask your accountant.</p>' + sgSelf('Type them myself on the Taxes page' + self, 'taxes');
  else if (id === 'pay') h += sgBtn(s.done ? '✓ You said this looks right' : 'Yes, this looks right', 'mark', ' data-key="pay"' + (s.done ? ' disabled' : ''), s.done ? '' : 'green') + '</div><p class="hint">These are ready from day one. You pick one each time a guest pays.</p>' + sgSelf('Add or rename one on the Posting Codes page' + self, 'codes');
  else if (id === 'final') h += '</div>' + sgFinal(g, s);
  return h;
}
// A hotel made from the ready-made template: every room number, by kind of room, so a person can check them before "Yes, these rooms are right"
const sgTplRooms = g => `<div class="sgtpl"><b>These rooms came ready-made with your hotel. Are they your real rooms?</b><ul class="sgrooms">${(g.roomList || []).filter(t => t.n > 0).map(t => `<li><b>${esc(t.name)}</b> (${t.n}): ${esc(t.nos)}</li>`).join('')}</ul></div>`;
function sgFinal(g, s) {
  if (g.missing.length) return `<ul class="sgmiss">${g.steps.slice(0, 6).filter(x => !x.done).map(x => `<li><a href="#" data-sg="step" data-id="${x.id}">${esc(x.title)}</a></li>`).join('')}</ul>`;
  if (s.done) return '';
  const soon = g.private && !g.live;
  let h = '';
  if (soon) h += `<div class="sgwarn"><b>Going live ends set-up help.</b> After it, support can no longer set up your rooms and prices for you.${g.helpOn ? '' : ' (Set-up help is off now.)'}</div>` + (g.mayLive ? `<div class="sgbtns">${sgBtn('My hotel is ready, go live', 'live', '', 'green')}</div>` : '<p class="hint">Only the owner of the hotel can press “My hotel is ready, go live”.</p>');
  else h += `<div class="sgbtns">${sgBtn('My hotel is ready', 'mark', ' data-key="ready"', 'green')}</div>`;
  h += `<div class="sgtry"><b>Want to try one practice reservation first?</b><p class="hint">${soon ? '<b>Careful:</b> the first reservation or check-in makes your hotel live and ends set-up help, even a practice one.' : 'You can cancel it afterwards. It stays in your reports as a cancelled reservation.'}</p><button type="button" class="btn sgbig" data-sg="practice">Make a practice reservation</button></div>`;
  return h;
}
// "More you can set up": the button of each line
function sgMoreBtn(g, x) {
  const go = (label, tab) => `<button type="button" class="btn sm" data-sg="self" data-tab="${tab}">${label}</button>`, press = (label, attr) => `<button type="button" class="btn sm" data-sg="press" data-attr="${attr}">${label}</button>`;
  const boss = ['owner', 'manager'].includes(S.me.role);
  if (x.id === 'logins') return (boss ? go('Open', 'users') : '') + (x.done ? '' : '<button type="button" class="btn sm" data-sg="mark" data-key="alone">I work alone</button>');
  if (x.id === 'mail') return typeof omOpen === 'function' && (S.me.role === 'owner') && !(S.me.master && g.private) ? press('Open', 'pv:mailwin') : '<span class="hint">Only the owner can set this.</span>';
  if (x.id === 'import') return go('Open', 'import') + (sgAI('importHelp') ? '<button type="button" class="btn sm" data-sg="ai" data-k="importHelp">Bring over guests and bookings from your old system</button>' : '');
  if (x.id === 'web') return boss ? press('Open', 'ca:chGo:web') : '';
  if (x.id === 'ota') return g.private && S.me.role === 'owner' && !S.me.master ? press('Who can see my hotel', 'pv:open') : boss ? press('Open', 'ca:chGo:chan') : '';
  if (x.id === 'kiosk') return typeof kwOpen === 'function' ? press('Open', 'ki:open') : '';
  return go('Open', { rules: 'policies', audit: 'audit', guestinfo: 'guestinfo', hks: 'hks', card: 'card', notifs: 'notifs' }[x.id]);
}
function sgDraw() {
  const box = $('#sgBody'); if (!box) return;
  const g = SG.g, head = `<div class="sgtop"><b class="sgtitle">Set up your hotel</b><button type="button" class="sgx" data-sg="close" aria-label="Close">✕</button></div>`;
  if (!g) { box.innerHTML = head + (SG.err ? `<p class="sgwarn" role="alert">${esc(SG.err)}</p><div class="sgbtns">${sgBtn('Try again', 'reload', '', 'blue')}</div>` : '<p class="hint">One moment…</p>'); return; }
  const sc = $('#sgBox'), y = sc.scrollTop;
  if (SG.more === null) SG.more = !sgPhone();
  const top = g.ready ? `<div class="sgready"><div class="sgparty" aria-hidden="true">🎉</div><b>Your hotel is ready</b><p>Well done. You can take your first guest now.</p><div class="sgbtns">${sgBtn('Make the first reservation', 'press', ' data-attr="act:newRes"', 'green')}${['owner', 'manager'].includes(S.me.role) ? sgBtn('Add your staff', 'self', ' data-tab="users"') : ''}</div><p class="hint">This card is gone from Home now. You find the guide again under Help.</p></div>`
    : `<div class="sgprog"><div class="sgprow"><span class="sgpct">${g.pct}%</span><span class="sgof">Step ${g.stepNo} of ${g.total}</span></div>${sgBar(g)}<p class="hint">100% means ready for your first guest. Nothing here is saved until you press a button.</p></div>`;
  const steps = g.steps.map(s => { const on = SG.open === s.id; return `<div class="sgstep${s.done ? ' done' : ''}${on ? ' on' : ''}" data-step="${s.id}"><button type="button" class="sgsh" data-sg="step" data-id="${s.id}" aria-expanded="${on}"><span class="sgtick" role="img" aria-label="${s.done ? 'Done' : 'Not done yet'}">${s.done ? '✓' : s.n}</span><span class="sgst"><b>${esc(s.title)}</b>${on ? '' : `<small>${esc(s.done ? s.detail : s.why)}</small>`}</span><span class="sgchip">${s.done ? 'Done' : 'Not done'}</span></button>${on ? `<div class="sgbody">${sgStepBody(g, s)}</div>` : ''}</div>`; }).join('');
  const more = `<div class="sgmore${SG.more ? ' on' : ''}"><button type="button" class="sgmh" data-sg="more" aria-expanded="${!!SG.more}"><b>More you can set up</b><small>${g.moreDone} of ${g.more.length} done · does not count toward the percent</small></button>${SG.more ? g.more.map(x => `<div class="sgm${x.done ? ' done' : ''}" data-more="${x.id}"><span class="sgtick" role="img" aria-label="${x.done ? 'Done' : 'Not done yet'}">${x.done ? '✓' : ''}</span><span class="sgst"><b>${esc(x.title)}</b><small>${esc(x.why)}</small></span><span class="sgmb">${sgMoreBtn(g, x)}${x.ticked ? `<button type="button" class="sglink" data-sg="mark" data-key="more:${x.id}" data-off="1">Not done after all</button>` : x.done ? '' : `<button type="button" class="sglink" data-sg="mark" data-key="more:${x.id}">I have done this</button>`}</span></div>`).join('') : ''}</div>`;
  const foot = `<div class="sgend">${g.ready ? '' : g.hidden || !g.wanted ? '<button type="button" class="sglink" data-sg="show">Show the guide on Home</button>' : '<button type="button" class="sglink" data-sg="hide">Hide the guide on Home</button>'}<button type="button" class="sglink" data-as="help" data-id="setupguide">❓ Help</button><button type="button" class="btn" data-sg="close">Close</button></div>`;
  box.innerHTML = head + (SG.err ? `<p class="sgwarn" role="alert">${esc(SG.err)}</p>` : '') + top + `<div class="sgsteps">${steps}</div>` + more + foot;
  sc.scrollTop = y;
}

/* ---------- actions ---------- */
async function sgDo(fn) {
  if (SG.busy) return; SG.busy = true; SG.err = '';
  try { await fn(); } catch (e) { SG.err = sgPlain(e); if (!$('#sgBox')) toast(SG.err, true); }
  SG.busy = false; sgDraw();
}
// the same thing a button elsewhere in the app does, pressed for the person
function sgPress(attr) {
  const [k, v, tab] = String(attr).split(':'), b = document.createElement('a'); b.href = '#'; b.dataset[k] = v; if (tab) b.dataset.tab = tab; b.hidden = true;
  document.body.appendChild(b); b.click(); b.remove();
}
function sgLeave(away) { const b = $('#sgBox'); if (b) b.remove(); SG.at = 0; SG.away = !!away; }
const SG_ASK = { address: 'What is your hotel’s address and phone number? They go on receipts.', rooms: 'Which room numbers do you have, and what kind of room is each one?', prices: 'What do you charge a night for each kind of room? Like “king is 59.99, double 69”.', taxes: 'What taxes do you charge on a room? Like “6 percent state and 7 city”. Or say “no tax”.' };
async function sgAfter(g) {   // a step just turned done: open the next one, or show "Your hotel is ready"
  const was = SG.g; SG.g = g; SG.at = Date.now();
  if (g.ready) { SG.open = ''; SG.done = true; } else if (!g.steps.some(s => s.id === SG.open && !s.done)) SG.open = g.next;
  if (was && was.pct !== g.pct && !$('#sgBox')) render();
}
async function sgClick(a, el) {
  if (a === 'open') return sgOpen(el.dataset.id || '');
  if (a === 'close') return sgClose();
  if (a === 'reload') return sgDo(() => sgLoad(true));
  if (a === 'step') { SG.open = SG.open === el.dataset.id ? '' : el.dataset.id; SG.tz = false; return sgDraw(); }
  if (a === 'more') { SG.more = !SG.more; return sgDraw(); }
  if (a === 'tzopen') { SG.tz = !SG.tz; return sgDraw(); }
  if (a === 'hide' || a === 'show') return sgDo(async () => { const r = await op('setupGuide', { act: a }); SG.g = r.guide; SG.at = Date.now(); if (!$('#sgBox')) render(); toast(a === 'hide' ? 'Hidden. You find the set-up guide again under Help.' : 'The set-up guide is back on Home.'); });
  if (a === 'mark') return sgDo(async () => { const r = await op('setupGuide', { act: 'mark', key: el.dataset.key, on: !el.dataset.off }); await sgAfter(r.guide); });
  if (a === 'tz') {
    const sel = $('#sgTz'), tz = sel ? sel.value : '', name = sel ? sel.options[sel.selectedIndex].text : '';
    if (!tz || tz === SG.g.tz) { SG.err = 'Pick another time zone from the list first.'; return sgDraw(); }
    if (!confirm('Change your hotel’s time zone to ' + name + ' time?')) return;
    return sgDo(async () => { await op('setupGuide', { act: 'tz', tz }); SG.tz = false; await refresh().catch(() => {}); await sgLoad(true); toast('The time zone is ' + name + ' time now. Check that the clock is right.'); });
  }
  if (a === 'live') {
    if (!confirm('Go live now? Set-up help closes: support can no longer set up your hotel.')) return;
    return sgDo(async () => { const r = await api('/account/goLive', {}); if (typeof PV !== 'undefined' && PV.h) PV.h.setup = r.setup; SG.at = 0; const g = await sgLoad(true); if (g) await sgAfter(g); });
  }
  if (a === 'chat') { const step = el.dataset.step; sgLeave(); SG.resume = true; return run(() => scOpen('', { setup: step, ask: SG_ASK[step] })); }
  if (a === 'ai') {   // the extra AI helpers another file may offer (window.SetupAI); without it these buttons are never drawn
    const k = el.dataset.k, f = window.SetupAI; if (!sgAI(k)) return;
    sgLeave(); SG.resume = true;
    try { if (k === 'rates' || k === 'taxes') await f.photo(k); else if (k === 'site') await f.site(); else await f.importHelp(); } catch (e) { toast(sgPlain(e), true); }
    return;
  }
  if (a === 'self') {   // the normal Setup page; on the simple phone screens that means the full screens
    const tab = el.dataset.tab; sgLeave(true);
    if (typeof phOn === 'function' && phOn()) { phSetPref('full'); document.body.classList.remove('phone'); }
    return sgPress('act:setupGo:' + tab);
  }
  if (a === 'press') { const attr = el.dataset.attr; sgLeave(attr.startsWith('ca:')); if (attr === 'pv:mailwin' || attr === 'pv:open' || attr === 'ki:open') SG.resume = true; return sgPress(attr); }
  if (a === 'practice') { sgLeave(); return sgPress('act:newRes'); }
}
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-sg]'); if (!el) return; e.preventDefault();
  if (el.disabled) return;
  sgClick(el.dataset.sg, el);
});
window.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#sgBox') && !$('#asBox')) { e.preventDefault(); sgClose(); } });
// the AI helpers (setupai.js) say when what they can do changed (the AI PC came or went): draw the open guide again
document.addEventListener('setupai', () => { try { if ($('#sgBox')) sgDraw(); } catch (e) { /* drawn again the next time it opens */ } });

// The way back: after the chat (or another window the guide opened) closes, the guide opens again with fresh numbers;
// on a Setup page a small "Back to the set-up guide" button waits in the corner.
function sgPill() {
  const want = SG.away && !!S && sgMay() && (view.name === 'setup' || view.name === 'channels') && !$('#sgBox'); let b = $('#sgBack');
  if (want && !b) document.body.insertAdjacentHTML('beforeend', '<button type="button" id="sgBack" class="sgback" data-sg="open">◀ Back to the set-up guide</button>');
  else if (!want && b) b.remove();
  if (SG.away && S && view.name !== 'setup' && view.name !== 'channels') SG.away = false;
}
setInterval(() => {
  if (!S) { SG.resume = false; SG.away = false; sgPill(); return; }
  sgPill();
  if (SG.resume && !$('#modal').innerHTML.trim() && !sgDown()) { SG.resume = false; if (sgMay()) sgOpen(); }
}, 500);

/* ---------- Warn first: the first reservation or check-in makes a private hotel live (owner, Dec 31 2026) ----------
   The server is unchanged: it makes a private hotel live, for good, the moment its first reservation or check-in is saved, and that ends
   set-up help (goLive in cloud/src/hotel-dir.js). Here the person is told BEFORE that happens, once, and "Yes" carries on with what they pressed.
     1. startWiz (app.js): every way into the Walk-In / Create Reservation form passes through it (Home buttons on the computer and the simple
        phone Home, the Create menu, quick links, a click on the Tape Chart or the room list, "+ reservation" in a group, the scan-ID walk-in,
        the end of the set-up chat, the guide's own two buttons). AI Check-in and Catch up ask when they are opened.
     2. api() (app.js): the last net. Any request that would save a first reservation (walkIn, a new resSave, aiCheckIn, groupImport, an import
        of bookings) asks first if nobody has said yes yet, whatever screen it came from.
   Never for a hotel that is not private, one that is already live, or the master. Nothing is blocked: after "Yes" it goes on. */
const LV = { at: 0, p: null };
const LV_OPS = ['walkIn', 'aiCheckIn', 'groupImport'];
const lvSoon = () => !!S && !!S.me && !S.me.master && typeof pvPrivate === 'function' && pvPrivate() && !!PV.h.setup && !PV.h.setup.live;
// must the question still be asked? (not again inside the form they said yes for, and not twice within a few minutes)
const lvNeed = () => lvSoon() && !(typeof ED !== 'undefined' && ED && ED.lvYes) && Date.now() - LV.at > 15 * 60000;
function lvAsk() {
  if (LV.p) return LV.p;
  return LV.p = (async () => {
    // another desk may have made the first reservation a minute ago: ask the server before warning for nothing
    try { if (!sgDown()) { const w = await api('/auth/whoami'); if (S && w.hotel && PV.h && w.hotel.id === PV.h.id) pvFrom(w); } } catch (e) { /* no answer: warn all the same */ }
    if (!lvSoon()) return true;
    return new Promise(done => {
      const old = $('#lvBox'); if (old) old.remove();
      document.body.insertAdjacentHTML('beforeend', `<div class="mback lvback" id="lvBox"><div class="mbox sm lvbox" role="alertdialog" aria-modal="true" aria-labelledby="lvT" aria-describedby="lvM">
        <div class="lvt" id="lvT">This makes your hotel live</div>
        <p class="sgwarn" id="lvM">Going live ends set-up help: support can no longer set up your rooms and prices for you.</p>
        <p class="lvq">Your first reservation or check-in makes the hotel live for good. Continue?</p>
        <div class="lvbtns"><button type="button" class="btn sgbig" id="lvNo">Not yet</button><button type="button" class="btn green sgbig" id="lvYes">Yes, go live and continue</button></div>
        ${sgMay() ? '<button type="button" class="sglink" id="lvGuide">◀ Back to the set-up guide</button>' : ''}</div></div>`);
      const box = $('#lvBox'), end = (v, guide) => { box.remove(); window.removeEventListener('keydown', key, true); if (v) LV.at = Date.now(); done(v); if (guide) sgOpen('final'); };
      const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); } };
      window.addEventListener('keydown', key, true);
      $('#lvYes').onclick = () => end(true); $('#lvNo').onclick = () => end(false); if ($('#lvGuide')) $('#lvGuide').onclick = () => end(false, true);
      $('#lvNo').focus();
    });
  })().finally(() => { LV.p = null; });
}
// Run fn now, or after "Yes" when the warning is due. "Not yet" runs nothing.
function lvGate(fn) { if (!lvNeed()) return fn(); lvAsk().then(yes => { if (yes) fn(); }); }
// api() asks before a request that would save the hotel's first reservation, and notes afterwards that the hotel is live now.
const lvFirst = (path, body) => path === '/op' && !!body && (LV_OPS.includes(body.op) || (body.op === 'resSave' && !(body.a && Number(body.a.id))) || (body.op === 'importRun' && !!body.a && !['guests', 'companies'].includes(body.a.kind)));
async function lvApi(path, body) {
  if (!lvFirst(path, body) || !lvNeed()) return;
  if (!(await lvAsk())) { const e = new Error('Not saved. Your hotel is not live yet.'); e.cancelled = true; throw e; }
}
function lvSaved(path, body, j) { if (lvFirst(path, body) && lvSoon() && j && !j.queued) { PV.h.setup = { ...PV.h.setup, live: true, open: false, on: false }; PV.at = 0; SG.at = 0; } }
