// Hotel Desk: the simple "Phone" screens. Loaded last, so it shares app.js's helpers: S, M, ED, api, op, run, esc, money, balTxt, toast, $, B, refresh, render, view, openRes, openNew,
// resAction, openFolio, parseLicense, scanFill, scanBox, readForm, aiOn, asOn, boss, isHkRole, gname, dshort, rcBanner.
// Inside the Android or iPhone/iPad app (window.HotelAndroid or window.HotelIOS exists, see appBridge() in app.js) the Phone screens are the default; on any other phone-size screen they are an option. "Full Hotel Desk" goes back to the normal screens.
// The choice is remembered in localStorage (it only ever holds the word phone or full). Buttons here use data-ph="..." (not data-act), so the main click handler never sees them.
// The app side is android-hotel/ (see its README for the HotelAndroid contract).
'use strict';
const PH = { screen: 'home', q: '', found: null, scanMode: '' };
const phApp = () => { try { return !!appBridge(); } catch (e) { return false; } };
const phSmall = () => { try { return window.matchMedia('(max-width:600px)').matches; } catch (e) { return false; } };
const phPref = () => { try { return localStorage.getItem('hd_screen') || ''; } catch (e) { return ''; } };
const phSetPref = v => { try { localStorage.setItem('hd_screen', v); } catch (e) { /* the choice just is not remembered */ } };
const phCall = (fn, ...a) => { try { return appBridge()[fn](...a); } catch (e) { return undefined; } };
// Phone screens are on when chosen, or by default inside the app. Housekeeping logins and the master account keep their own screens.
const phOn = () => { if (!S || M || isHkRole()) return false; const p = phPref(); return p === 'phone' || (p !== 'full' && phApp()); };

/* ---------- the app helpers: stay signed in, lock ---------- */
const phSaveSession = () => { if (phApp()) phCall('saveSession'); };
const phClearSession = () => { if (phApp()) phCall('clearSession'); };
function phLockOn() { return phApp() && phCall('getAppLock') === true; }
function phLockToggle() {
  const st = phCall('biometricStatus');
  if (st === 'none') return toast("Set a screen lock (fingerprint, face or PIN) in your phone's Settings first, then try again.", true);
  if (st !== 'ok') return toast('This phone cannot lock the app.', true);
  const on = !phLockOn(); phCall('setAppLock', on);
  toast(on ? 'Locked. Hotel Desk will ask for your fingerprint, face or phone PIN when you open it.' : 'App lock is off.');
}
// What the full screens add to the user menu: the phone screen, the lock, the app download.
function phMenuItems() {
  const it = (label, attr) => `<a href="#" ${attr}>${label}</a>`, out = [];
  if (phApp() || phSmall()) out.push(it('Phone screen (simple)', 'data-ph="phone"'));
  if (phApp() && phCall('biometricStatus') !== 'unavailable') out.push(it(phLockOn() ? 'Turn off the fingerprint / face lock' : 'Lock the app with fingerprint / face', 'data-ph="lock"'));
  if (!phApp() && !/iPhone|iPad|iPod/.test(navigator.userAgent)) out.push('<a href="/hotel/app" download>Get the Android app</a>');
  return out;
}
// Inside the app, the full screens get a plain button in the top bar back to the simple screens (Dec 8: the owner could not find the way back in the person menu).
const phBackBtn = () => S && !M && !isHkRole() && phApp() && !phOn() ? '<button type="button" class="btn sm blue phback" data-ph="phone">📱 Simple screen</button>' : '';
// The hotel switch on the simple screens (Menu): the master goes back to all hotels; a person in more than one hotel picks the hotel.
function phHotelItems() {
  if (!S || !S.me) return '';
  if (S.me.master) { mhLoad(); return '<div class="phsw"><b>All hotels</b>' + mhLinks('button', 'btn') + '<button type="button" class="btn amber" data-act="mClose">◀ Hotel list (master page)</button></div>'; }
  const hs = S.me.hotels || []; if (hs.length < 2) return '';
  return '<div class="phsw"><b>Switch hotel</b>' + hs.map(h => h.current ? `<button type="button" class="btn on" disabled>✓ ${esc(h.name)}</button>` : `<button type="button" class="btn" data-act="switchHotel" data-h="${esc(h.id)}">${esc(h.name)}</button>`).join('') + '</div>';
}
// A line on the full Home screen of a small browser window: offer the phone screens.
const phBanner = () => !phApp() && phSmall() ? '<div class="phoffer"><a href="#" data-ph="phone">Use the simple Phone screen</a></div>' : '';

/* ---------- ID barcode from the app ---------- */
// The app calls this when the scanner finishes: (text) on success, ('', message) on cancel or error.
window.hotelAndroidScan = (text, err) => {
  const mode = PH.scanMode; PH.scanMode = '';
  if (err || !text) { if (err && err !== 'Cancelled') toast(err, true); return; }
  if (!S) return;
  const g = parseLicense(text);
  if (!g.last) return toast('That did not read as an ID barcode. Scan the large barcode on the back of the card.', true);
  if (mode === 'ai') { if (typeof aiScanGot === 'function') aiScanGot(g); return; }
  const fill = () => { scanFill(g); toast('ID read: ' + [g.first, g.last].filter(Boolean).join(' ') + '.' + (mode === 'walk' ? ' Now pick the room.' : '')); };
  if (mode === 'walk') return typeof lvGate === 'function' ? lvGate(() => { openNew('walkin'); fill(); }) : (openNew('walkin'), fill());   // setupguide.js: a private hotel that is not live is warned first
  else if (!ED) return;
  fill();
};
// The Scan ID button inside a reservation: the phone's camera instead of a barcode gun. Returns false when this is not the app.
function phScanFill() {
  if (!phApp() || typeof appBridge().scanId === 'undefined') return false;
  if (ED) readForm(); PH.scanMode = 'fill'; phCall('scanId'); return true;
}
function phScanNew() {
  if (phApp() && typeof appBridge().scanId !== 'undefined') { PH.scanMode = 'walk'; phCall('scanId'); return; }
  const go = () => { openNew('walkin'); scanBox(); }; if (typeof lvGate === 'function') lvGate(go); else go();   // (setupguide.js warns a private hotel that is not live first) a browser: type or paste the barcode text, or use a scanner gun
}

/* ---------- the Back button of the app ---------- */
window.hotelAndroidBack = () => {
  if (typeof hbBack === 'function' && hbBack()) return true;   // the history (app.js, "Back / Forward") goes one step back: closes the window or shows the screen before
  if ($('#modal') && $('#modal').innerHTML.trim()) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }
  if (!S) return false;
  if (phOn() && PH.screen !== 'home') { PH.screen = 'home'; render(); return true; }
  if (!phOn() && view.name !== 'home' && !isHkRole()) { view.name = 'home'; render(); return true; }
  return false;
};

/* ---------- the screens ---------- */
const phIn = () => S.res.filter(r => r.status === 'inhouse').sort(roomSort0);
function roomSort0(a, b) { return String(a.room).localeCompare(String(b.room), 'en', { numeric: true }); }
const phArr = () => S.res.filter(r => r.status === 'reserved' && r.arrive === B()).sort((a, b) => gname(a).localeCompare(gname(b)));
const phOut = () => phIn().filter(r => r.depart <= B());
const phCard = (r, btn) => `<div class="phcard"><a href="#" class="phinfo" data-act="openRes" data-id="${r.id}"><b>${typeof otaTag === 'function' ? otaTag(r) : ''}${r.room ? 'Room ' + esc(r.room) + ' · ' : ''}${esc(gname(r) || 'No name yet')}</b><span>${r.status === 'reserved' ? esc(r.type) + ' · ' : ''}${esc(dshort(r.arrive))} to ${esc(dshort(r.depart))}${r.conf ? ' · #' + esc(r.conf) : ''}${r.status === 'inhouse' && (S.bal[r.id] || 0) > 0 ? ' · <i class="phbal">Balance ' + balTxt(S.bal[r.id]) + '</i>' : ''}</span></a>${btn || ''}</div>`;
const phList = (rows, btn, empty) => rows.length ? rows.map(r => phCard(r, btn(r))).join('') : `<div class="phempty">${esc(empty)}</div>`;
const phCoBtn = r => `<button type="button" class="btn red phbtn" data-ph="co" data-id="${r.id}">Check out</button>`;
const phCiBtn = r => `<button type="button" class="btn green phbtn" data-ph="ci" data-id="${r.id}">Check in</button>`;
function phBody() {
  const n = PH.screen, d = B(), inn = phIn(), arr = phArr(), out = phOut();
  const tile = (ph, ic, label, sub, cls) => `<button type="button" class="phtile ${cls || ''}" ${ph}><span class="phic">${ic}</span><b>${label}</b>${sub ? `<span class="phsub">${sub}</span>` : ''}</button>`;
  if (n === 'arr') return `<h1>Arrivals today</h1>${phList(arr, phCiBtn, 'Nobody is due to arrive today.')}`;
  if (n === 'in') return `<h1>In house</h1>${phList(inn, phCoBtn, 'Nobody is checked in.')}`;
  if (n === 'out') { const rest = inn.filter(r => r.depart > d); return `<h1>Check out</h1><h2>Leaving today</h2>${phList(out, phCoBtn, 'Nobody is due out today.')}<h2>Staying longer</h2>${phList(rest, phCoBtn, 'Nobody else is in house.')}`; }
  if (n === 'ota') return vChannels();
  if (n === 'owner') return typeof ownScreen === 'function' ? ownScreen() : '';
  if (n === 'find') {
    const l = PH.found;
    return `<h1>Find guest</h1><form class="phfind" id="phFindForm"><input id="pfq" placeholder="Last name, phone or confirmation #" value="${esc(PH.q)}" autocomplete="off" enterkeyhint="search"><button type="submit" class="btn blue">Find</button></form>` +
      (l === null ? '<div class="phempty">Type a last name, a phone number or a confirmation number.</div>' : l.length ? l.map(r => phCard(r, '')).join('') : '<div class="phempty">Nobody found.</div>');
  }
  const hr = new Date().getHours(), hello = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  return `<div class="phgreet"><b>${hello}, ${esc(String(S.me.name).split(' ')[0])}</b><span>${esc(dshort(d))} · ${inn.length} in house · ${arr.length} arriving · ${out.length} leaving</span></div>
  <div class="phgrid">${aiOn() ? tile('data-aa="open"', '📷', 'AI Check-in', 'photo of the ID', 'ph-blue') : ''}${tile('data-ph="walk"', '🚶', 'Walk-in', 'new guest, no booking', 'ph-teal')}
  ${tile('data-ph="out"', '🚗', 'Check out', out.length + ' leaving today', 'ph-red')}${tile('data-ph="scan"', '🪪', 'Scan ID', 'barcode on the back', 'ph-green')}
  ${tile('data-ph="arr"', '🛎', 'Arrivals', arr.length + ' today')}${tile('data-ph="in"', '🧳', 'In house', inn.length + ' guests')}
  ${typeof ownCan === 'function' && ownCan() ? tile('data-ow="go"', '🏨', 'All my hotels', 'owner view') : ''}${tile('data-ph="find"', '🔎', 'Find guest', '')}${asOn() ? tile('data-as="open"', '💬', 'Ask', 'ask in plain words') : ''}${tile('data-as="help"', '❓', 'Help', 'how do I…?')}${typeof chTileSub === 'function' ? tile('data-ch="open"', '👥', 'Staff Chat', `<span data-chsub>${chTileSub()}</span>`) : ''}</div>
  <p class="phfull"><a href="#" data-ph="full">Full Hotel Desk</a></p>`;
}
function phPaint() {
  if (view.name === 'channels') PH.screen = 'ota'; else if (PH.screen === 'ota') PH.screen = 'home';   // the OTA page (ota.js) on the phone
  const home = PH.screen === 'home';
  $('#app').innerHTML = `<header class="phhead">${home ? '' : '<button type="button" class="btn sm" data-ph="home">◀ Home</button>'}<div class="brand"><img src="icon.png" alt=""><span>${esc(S.config.name)}</span></div>${S.me.master ? '<button type="button" class="btn sm amber" data-act="mClose" title="All hotels">◀ Hotels</button>' : (S.me.hotels || []).length > 1 ? '<button type="button" class="btn sm" data-ph="more" title="Switch hotel">⇄</button>' : ''}${typeof chBtn === 'function' ? chBtn() : ''}${typeof nfBell === 'function' ? nfBell() : ''}<button type="button" class="btn sm" data-ph="more" aria-label="Menu">☰ Menu</button></header>
  <main class="phmain">${typeof pvStrip === 'function' ? pvStrip() : ''}${typeof trialBanner === 'function' ? trialBanner() : ''}${rcBanner()}${PH.screen === 'home' && typeof sgCard === 'function' ? sgCard() : PH.screen === 'home' && typeof pvSteps === 'function' ? pvSteps() : ''}${phBody()}</main>`;
}
function phMore() {
  const lock = phApp() && phCall('biometricStatus') !== 'unavailable';
  $('#modal').innerHTML = `<div class="mback"><div class="mbox sm"><div class="mtitle">${esc(S.me.name)}</div><div class="phmenu">
    ${phHotelItems()}
    ${boss() ? '<button type="button" class="btn" data-ca="chGo" data-tab="rooms">Online (OTA &amp; Website)</button>' : ''}
    <button type="button" class="btn" data-as="help">❓ Help</button>
    <button type="button" class="btn" data-ph="full">Full Hotel Desk</button>
    ${lock ? `<button type="button" class="btn" data-ph="lock2">${phLockOn() ? 'Turn off the fingerprint / face lock' : 'Lock the app with fingerprint / face'}</button>` : ''}
    ${typeof pnPhoneBtn === 'function' ? pnPhoneBtn() : ''}
    <button type="button" class="btn" data-act="myPw">My password</button>
    ${typeof pvPhoneBtn === 'function' ? pvPhoneBtn() : ''}
    ${phApp() || /iPhone|iPad|iPod/.test(navigator.userAgent) ? '' : '<a class="btn" href="/hotel/app" download>Get the Android app</a>'}
    <button type="button" class="btn red" data-act="logout">Sign out</button>
    <button type="button" class="btn" data-act="closeModal">Close</button></div></div></div>`;
}
async function phCheckOut(id) {
  const r = S.res.find(x => x.id === +id); if (!r) return;
  const bal = S.bal[r.id] || 0;
  if (!confirm('Check out ' + (gname(r) || 'this guest') + (r.room ? ' from room ' + r.room : '') + '?' + (bal > 0 ? '\n\nThe folio shows a balance of ' + money(bal) + '.' : ''))) return;
  try { await op('checkOut', { id: r.id }); }
  catch (e) {
    if (e.status === 412 && boss() && confirm(e.message + '\n\nCheck out anyway and leave the balance on the folio?')) await op('checkOut', { id: r.id, force: true });
    else if (e.status === 412) { toast(e.message, true); return openFolio(r.id); }
    else throw e;
  }
  await refresh(); toast('Checked out.');
}
const phFind = q => run(async () => { PH.q = String(q || '').trim(); PH.found = PH.q ? (await api('/find?q=' + encodeURIComponent(PH.q))).list : null; render(); });
function phGo(screen) { PH.screen = screen; if (screen !== 'find') { PH.found = null; PH.q = ''; } view.name = 'home'; render(); const f = $('#pfq'); if (f) f.focus(); }

document.addEventListener('click', e => {
  const el = e.target.closest('[data-ph]'); if (!el) return; e.preventDefault();
  if (document.activeElement && document.activeElement.closest && document.activeElement.closest('.menu')) document.activeElement.blur();
  const a = el.dataset.ph;
  if (['home', 'arr', 'in', 'out', 'find', 'owner'].includes(a)) return phGo(a);
  if (a === 'walk') return openNew('walkin');
  if (a === 'scan') return phScanNew();
  if (a === 'more') return phMore();
  if (a === 'ci') return run(async () => { await openRes(el.dataset.id); await resAction('checkIn'); });
  if (a === 'co') return run(() => phCheckOut(el.dataset.id));
  if (a === 'phone') { phSetPref('phone'); PH.screen = 'home'; view.name = 'home'; return render(); }
  if (a === 'full') { $('#modal').innerHTML = ''; phSetPref('full'); view.name = 'home'; return render(); }
  if (a === 'lock') return phLockToggle();
  if (a === 'lock2') { phLockToggle(); return phMore(); }
});
document.addEventListener('submit', e => { if (e.target.id === 'phFindForm') { e.preventDefault(); phFind($('#pfq').value); } });
