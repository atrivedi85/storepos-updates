// End-to-end test of the installed app on an Android test phone, against the local copy of the website (site.mjs).
// Run by android-suite/test/e2e/run.sh in the Android workflow. Native parts are read with uiautomator, pages through the web view's
// remote debugging (test builds only). Every check is reported; screenshots go to out/.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { totp, PASSWORD, USERS } from './site.mjs';

const P = 'com.trivedipos.suite', APK = process.argv[2], SENDER = process.argv[3], RELEASE = process.argv[4], OUT = 'out';
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
fs.mkdirSync(OUT, { recursive: true });
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 80e6, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = c => { try { return adb('shell', c).toString(); } catch (e) { return String(e.stdout || '') + String(e.stderr || ''); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = name => { try { fs.writeFileSync(`${OUT}/${name}.png`, adb('exec-out', 'screencap', '-p')); } catch (e) { console.log('no screenshot ' + name); } };
const control = q => execFileSync('curl', ['-sk', '--noproxy', '*', '--resolve', 'trivedipos.com:443:127.0.0.1', 'https://trivedipos.com/__test/' + q]).toString();

// ------------------------------------------------------------------ native screen
const unxml = s => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#10;/g, '\n').replace(/&amp;/g, '&');
function ui() {
  for (let i = 0; i < 3; i++) {
    sh('rm -f /sdcard/ui.xml'); sh('uiautomator dump /sdcard/ui.xml');
    const x = sh('cat /sdcard/ui.xml');
    if (x.includes('<node')) return [...x.matchAll(/<node ([^>]*?)\/?>/g)].map(m => {
      const a = {}; for (const k of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[k[1]] = unxml(k[2]);
      const b = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(a.bounds) || [0, 0, 0, 0, 0];
      a.x1 = +b[1]; a.y1 = +b[2]; a.x2 = +b[3]; a.y2 = +b[4]; a.cx = (a.x1 + a.x2) >> 1; a.cy = (a.y1 + a.y2) >> 1;
      return a;
    });
  }
  return [];
}
const says = (n, what) => what instanceof RegExp ? what.test(n.text) || what.test(n['content-desc']) : n.text === what || n['content-desc'] === what;
const find = what => ui().find(n => says(n, what));
async function wait(fn, what, ms = 20000) {
  const end = Date.now() + ms; let last;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = e; }
    if (Date.now() > end) throw new Error('waited for ' + what + (last ? ' (' + last.message + ')' : ''));
    await sleep(600);
  }
}
const see = (what, ms) => wait(() => find(what), String(what), ms);
const tapNode = n => sh(`input tap ${n.cx} ${n.cy}`);
const tap = async (what, ms) => { tapNode(await see(what, ms)); await sleep(900); };
const key = async (k, ms = 1500) => { sh('input keyevent ' + k); await sleep(ms); };
const back = ms => key(4, ms);
const resumed = () => (/(?:topResumedActivity|mResumedActivity|ResumedActivity)[=:]?\s*ActivityRecord\{\S+ \S+ ([\w.]+)\/([\w.$]+)/.exec(sh('dumpsys activity activities')) || [])[1] || '';
const inFront = () => resumed() === P;
const launch = async (ms = 2500) => { sh(`am start -n ${P}/.MainActivity -a android.intent.action.MAIN -c android.intent.category.LAUNCHER`); await sleep(ms); };
const ime = () => /mInputShown=true/.test(sh('dumpsys input_method'));
const imeTop = () => { const m = [...sh('dumpsys window windows').matchAll(/type=ime[^\n]*?frame=\[\d+,(\d+)\]\[\d+,\d+\][^\n]*?visible=true/g)]; return m.length ? Math.max(...m.map(x => +x[1])) : 0; };

let messages = [];
function closeMessage() {
  const l = ui(), ok = l.find(n => n.package === P && n.text === 'OK' && /Button/.test(n.class));
  if (!ok) return false;
  messages.push(l.filter(n => n.text && n !== ok).map(n => n.text).join(' ')); tapNode(ok); return true;
}

// ------------------------------------------------------------------ web pages (Chrome DevTools of the web views)
let forwarded = '';
async function targets() {
  const pid = sh('pidof ' + P).trim().split(/\s+/)[0]; if (!pid) return [];
  if (forwarded !== pid) { adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid); forwarded = pid; }
  const l = await (await fetch('http://127.0.0.1:9222/json', { signal: AbortSignal.timeout(5000) })).json();
  return l.filter(t => t.type === 'page').map(t => { let d = {}; try { d = JSON.parse(t.description); } catch (e) { /* none */ } return { ...t, d }; });
}
const conns = new Map();
async function cdp(t) {
  let c = conns.get(t.id);
  if (c && c.ws.readyState === 1) return c;
  const ws = new WebSocket(`ws://127.0.0.1:9222/devtools/page/${t.id}`), waiting = new Map(); let id = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no devtools')); setTimeout(() => no(new Error('devtools timeout')), 5000); });
  ws.onmessage = e => { const m = JSON.parse(e.data); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w[1](new Error(m.error.message)) : w[0](m.result); } };
  c = { ws, send: (method, params) => new Promise((ok, no) => { const n = ++id; waiting.set(n, [ok, no]); ws.send(JSON.stringify({ id: n, method, params })); setTimeout(() => { if (waiting.delete(n)) no(new Error(method + ' timed out')); }, 10000); }) };
  conns.set(t.id, c); return c;
}
/** The web view that is on screen and whose address matches. */
async function page(re, ms = 30000) {
  return wait(async () => {
    const l = (await targets()).filter(t => re.test(t.url));
    const t = l.find(x => x.d.visible && x.d.attached !== false) || null;
    if (!t) return null;
    const c = await cdp(t);
    const ev = async expr => { const r = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    try { if (await ev('document.readyState') !== 'complete') return null; }
    catch (e) { closeMessage(); throw e; }
    return {
      t, ev, url: () => ev('location.href'), text: () => ev('document.body.innerText'),
      until: (expr, what, ms2 = 20000) => wait(async () => { try { return await ev(expr); } catch (e) { if (/timed out/.test(e.message) && closeMessage()) conns.delete(t.id); throw e; } }, what || expr, ms2),
      /** A real finger tap on an element (CSS selector, or a JS expression that gives the element). */
      tap: async sel => {
        const find = sel.startsWith('js:') ? sel.slice(3) : `document.querySelector(${JSON.stringify(sel)})`;
        await wait(() => ev(`(()=>{const e=${find};if(e)e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});return !!e})()`), 'element ' + sel, 15000);
        await sleep(500);
        const r = await wait(() => ev(`(()=>{const e=${find};if(!e)return null;e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});const r=e.getBoundingClientRect();return r.width?{x:r.x+r.width/2,y:r.y+r.height/2}:null})()`), 'element ' + sel, 15000);
        await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [r] });
        await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(900);
      },
      type: async (sel, words) => { await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.focus();if(e.select)e.select()})()`); await c.send('Input.insertText', { text: words }); },
    };
  }, 'page ' + re, ms);
}
const BOOKS = /trivedipos\.com\/books\/(\?|#|$)/, PDF = /\/pdfstudio\/app/, AI = /\/ai\/(\?|#|$)/, SIGNIN = /\/(signin|books\/login)/;

// ------------------------------------------------------------------ checks
const results = [];
async function check(name, fn) {
  if (only && !only.test(name)) return;
  const t0 = Date.now();
  messages = [];
  sh(`log -t TrivediSuite "test: ${name.replace(/[^\w ,.-]/g, '')}"`);
  try { const note = await fn(); results.push(['PASS', name, note || '']); }
  catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); shot('fail-' + name.replace(/\W+/g, '-').slice(0, 50)); try { console.log('screen words: ' + ui().filter(n => n.text || n['content-desc']).map(n => n.text || n['content-desc']).slice(0, 40).join(' | ').slice(0, 900)); } catch (x) { /* none */ } }
  const r = results[results.length - 1];
  try { const b = (await targets()).find(t => /\/books\//.test(t.url) && !/login/.test(t.url)); if (b && await (await cdp(b)).send('Runtime.evaluate', { expression: "/Unlock your books/.test(document.body.innerText)", returnByValue: true }).then(x => x.result.value)) console.log('note: Ledger Desk is asking for the password ' + await (await cdp(b)).send('Runtime.evaluate', { expression: "JSON.stringify({ageSeconds:Math.round(performance.now()/1000),kept:Object.keys(sessionStorage),history:history.length,nav:performance.getEntriesByType('navigation')[0].type,url:location.href,ref:document.referrer})", returnByValue: true }).then(x => x.result.value)); } catch (e) { /* no books open */ }
  console.log(`${r[0]} ${r[1]} ${r[2]} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}
const need = (c, m) => { if (!c) throw new Error(m); };

// ------------------------------------------------------------------ helpers for the app
const HOME_WORDS = /^(Good (morning|afternoon|evening)).*/;
// Dec 30 2026: TrivediAI's own page greets the same way on a phone ("Good morning, Sam"), so the greeting alone no longer means Home.
// Home also shows its account button and, unlike a wide screen inside an app, no "Home" tab.
const atHome = (l = ui()) => l.some(n => says(n, HOME_WORDS)) && l.some(n => n['content-desc'] === 'Account, settings and sign out') && !l.some(n => n['content-desc'] === 'Home');
const seeHome = ms => wait(() => atHome(), 'Home', ms);
async function home() {
  for (let i = 0; i < 6; i++) {
    if (!inFront()) await launch();
    const l = ui();
    const alert = l.find(n => n.package === P && n.text === 'OK' && /Button/.test(n.class));   // a page's message box
    if (alert) { tapNode(alert); await sleep(900); continue; }
    if (atHome(l)) return;
    const row = l.find(n => says(n, /^Apps\. Switch to Home/));
    if (row) { tapNode(row); await sleep(900); const h = find('Home'); if (h) { tapNode(h); await sleep(900); continue; } }
    const tabHome = l.find(n => n['content-desc'] === 'Home');
    const own = tabHome ? null : await pageApps();   // TrivediAI's own "Apps" button, when the app shows no row
    if (own) { await own.tap('.lktabs [data-lkapps]'); const h = find('Home'); if (h) { tapNode(h); await sleep(900); continue; } }
    if (tabHome) tapNode(tabHome); else sh('input keyevent 4');
    await sleep(1200);
  }
  await seeHome(3000);
}
async function openApp(name) {
  await home();
  await tap(name);
  return page(name === 'Ledger Desk' ? BOOKS : name === 'PdfStudio' ? PDF : AI);
}
// Ledger Desk asks for the password again after the app has been closed (its key is not kept on the phone): type it, as a person would.
async function unlockIfAsked(p) {
  await p.until("!!(window.ledgerDeskApp&&ledgerDeskApp.S)||!!document.getElementById('ulPw')", 'the books or the unlock box');
  if (await p.ev("!!document.getElementById('ulPw')")) { await p.type('#ulPw', PASSWORD); await p.ev("document.getElementById('ulGo').click()"); }
  await p.until("!!(window.ledgerDeskApp&&ledgerDeskApp.S)", 'the books');
}
// TrivediAI on a phone has its own tabs with "Apps" at the end, and the app then shows no row of its own (Dec 30 2026).
const AI_ANY = /trivedipos\.com\/ai\//, OWN_APPS = "!!document.querySelector('.lktabs [data-lkapps]')&&(document.documentElement.classList.contains('ph')||matchMedia('(max-width:600px)').matches)";
async function pageApps() {
  try {
    if (!(await targets()).some(t => AI_ANY.test(t.url) && t.d.visible && t.d.attached !== false)) return null;
    const p = await page(AI_ANY, 6000);
    return await p.ev(OWN_APPS) ? p : null;
  } catch (e) { return null; }
}
// The app's own way (its row, its tabs, Home's account button) when it is on the screen; else TrivediAI's own "Apps" button. The row goes away
// a moment after TrivediAI's tabs appear, so a row that is seen is looked at twice. (A page that is not on the screen can still be reached by
// the test's tools, so "is the page's button there" alone does not say which app is in front.)
const NATIVE_APPS = /^Apps\. Switch to Home|^More$|Account, settings and sign out/;
async function switcher(item) {
  // the app's row first: Ledger Desk's own page also has a button called "More"
  const mine = () => { const l = ui(); return l.find(x => says(x, /^Apps\. Switch to Home/)) || l.find(x => says(x, NATIVE_APPS)); };
  let n = mine();
  if (n) { await sleep(1600); n = mine(); }
  if (n) { tapNode(n); await sleep(900); }
  else { const p = await pageApps(); if (p) await p.tap('.lktabs [data-lkapps]'); else await tap(NATIVE_APPS); }
  if (item) await tap(item);
}
async function menu(item) {
  await home();
  await tap('Account, settings and sign out');
  if (item) await tap(item);
}
async function signIn(email) {
  const s = await page(SIGNIN);
  await s.until("!!document.getElementById('pw')", 'the password box');
  await s.type('#user', email); await s.type('#pw', PASSWORD);
  await s.tap('#go');
  return s;
}
async function signOut() {
  await menu('Sign out');
  await tap(/^Sign out$/);
  await page(SIGNIN);
}

// ================================================================== the run
sh('settings put global hide_error_dialogs 1');
sh('settings put secure show_ime_with_hard_keyboard 1');
sh('settings put global window_animation_scale 0');
adb('install', '-r', APK); adb('install', '-r', SENDER);
sh(`pm grant ${P} android.permission.POST_NOTIFICATIONS`);
adb('logcat', '-G', '16M'); adb('logcat', '-c');

await check('first launch shows the sign-in screen', async () => {
  await launch(1500); shot('01-splash');
  const s = await page(SIGNIN, 60000);
  await s.until("!!document.getElementById('pw')", 'the password box');
  await see('Privacy and delete account'); await sleep(1500); shot('02-signin');
  need(inFront(), 'the app is not in front');
});

await check('sign-in: the keyboard does not cover the password box or the button', async () => {
  const s = await page(SIGNIN);
  await s.tap('#pw'); await wait(ime, 'the keyboard', 10000); await sleep(1500); shot('03-signin-keyboard');
  const m = await s.ev("(()=>{const r=document.getElementById('pw').getBoundingClientRect();return{bottom:r.bottom,vh:visualViewport.height,top:r.top}})()");
  need(m.top >= 0 && m.bottom <= m.vh + 1, 'password box is hidden: ' + JSON.stringify(m));
  await back(1200);
  return JSON.stringify(m);
});

await check('rotating on the sign-in screen keeps what was typed', async () => {
  const s = await page(SIGNIN);
  await s.type('#user', 'half typed'); 
  sh('wm user-rotation lock 1'); await sleep(2500); shot('04-signin-landscape');
  const q = await page(SIGNIN);
  const v = await q.ev("document.getElementById('user').value");
  const box = await q.ev("(()=>{const r=document.activeElement.getBoundingClientRect();return{id:document.activeElement.id,top:r.top,bottom:r.bottom,vh:innerHeight}})()");
  const typing = ime();
  sh('wm user-rotation lock 0'); await sleep(2500);
  need(v === 'half typed', 'value is now ' + JSON.stringify(v));
  need(!typing || (box.id && box.top >= -1 && box.bottom <= box.vh + 1), 'the box being typed in is hidden: ' + JSON.stringify(box));
  return JSON.stringify({ keyboard: typing, ...box });
});

await check('two-step code screen', async () => {
  const s = await signIn(USERS.tina);
  await s.until("/authenticator app/.test(document.body.innerText)", 'the code screen'); await sleep(800); shot('05-two-step');
  const sel = await s.ev("(()=>{const i=[...document.querySelectorAll('input')].find(x=>x.offsetParent&&x.type!=='checkbox');return i?'#'+i.id:''})()");
  await s.type(sel, totp()); await s.tap('#go');
  await seeHome(30000); sleep(800); shot('06-home-after-two-step');
  await signOut();
});

await check('sign in lands on Home with the three apps and the shortcuts', async () => {
  await signIn(USERS.sam);
  await seeHome(30000); await sleep(2500); shot('07-home');
  for (const w of ['Ledger Desk', 'PdfStudio', 'TrivediAI', 'Ask TrivediAI', 'Scan to PDF', 'Scan a receipt']) need(find(w), 'Home has no ' + w);
});

await check('Ledger Desk opens without asking for the password again', async () => {
  const p = await openApp('Ledger Desk');
  await p.until("!!(window.ledgerDeskApp&&ledgerDeskApp.S)", 'the books'); await sleep(2000); shot('08-ledger');
  need(await p.ev("!document.getElementById('pw')"), 'it asked for the password');
  need(await p.ev("document.documentElement.classList.contains('inapp')"), 'the page does not know it is in the app');
});

await check('PdfStudio opens signed in (real editor)', async () => {
  const p = await openApp('PdfStudio');
  await p.until("/Scan/.test(document.body.innerText)&&!/Sign in/.test(document.title)", 'PdfStudio'); await sleep(1500); shot('09-pdfstudio');
});

await check('TrivediAI opens signed in', async () => {
  const p = await openApp('TrivediAI');
  await p.until("!!document.getElementById('q')&&/Sam/.test(document.body.innerText)", 'the chat'); await sleep(1500); shot('10-trivediai');
});

await check('Apps row and switcher: switching keeps each page as it was', async () => {
  let p = await openApp('TrivediAI');
  await p.type('#q', 'typed and left here');
  if (ime()) await back(1200);
  p = await page(AI);
  await switcher(); shot('11-apps-sheet'); await tap('PdfStudio');
  await page(PDF);
  await switcher('TrivediAI');
  p = await page(AI);
  need(await p.ev("document.getElementById('q').value") === 'typed and left here', 'the words were lost');
  await p.ev("document.getElementById('q').value=''");
});

await check('one bottom bar in TrivediAI: its own tabs end in Apps and the app shows no row; the other apps keep the Apps row', async () => {
  let p = await openApp('TrivediAI');
  await p.until(OWN_APPS, 'the Apps button at the end of the page tabs');
  await wait(() => !find(/^Apps\. Switch/), 'the app row to go away', 10000);
  const inset = await p.ev("getComputedStyle(document.documentElement).getPropertyValue('--app-bottom-inset').trim()");
  need(inset === '0px', 'the page was told the app covers ' + inset + ' of its bottom');
  const b = await p.ev("(()=>{const n=document.querySelector('.lktabs'),r=n.getBoundingClientRect(),a=n.querySelector('[data-lkapps]').getBoundingClientRect();return {gap:Math.round(innerHeight-r.bottom),w:Math.round(a.width),right:Math.round(innerWidth-a.right),tabs:n.querySelectorAll('[data-lktab]').length}})()");
  need(b.gap === 0 && b.w >= 44 && b.right >= 0, 'the tabs do not sit at the bottom or Apps does not fit: ' + JSON.stringify(b));
  shot('11a-trivediai-one-bar');
  await p.tap('.lktabs [data-lkapps]'); await see('Account and settings', 8000); shot('11b-apps-from-the-page');
  await tap('Ledger Desk'); p = await page(BOOKS); await unlockIfAsked(p);
  await see(/^Apps\. Switch/, 8000);
  await switcher('PdfStudio'); await page(PDF); await see(/^Apps\. Switch/, 8000);
  // My code has its own copy of the tabs
  await switcher('TrivediAI'); p = await page(AI);
  if (!await p.ev("!!document.querySelector('[data-lktab=code]')")) return JSON.stringify(b) + '; this login has no Code tab, My code not tried';
  await p.tap('[data-lktab=code]');
  p = await page(/\/ai\/mycode\//); await p.until(OWN_APPS, 'the Apps button on the My code page');
  await wait(() => !find(/^Apps\. Switch/), 'the app row to stay away on My code', 10000); shot('11c-mycode-one-bar');
  await p.tap('.lktabs [data-lkapps]'); await see('Account and settings', 8000); await back();
  await back(2500); await page(AI);
  return JSON.stringify(b) + '; My code too';
});

await check('Back in Ledger Desk: closes a sheet, then goes back, then Home, then leaves the app', async () => {
  let p = await openApp('Ledger Desk');
  await p.until("!!(window.ledgerDeskApp&&ledgerDeskApp.S)", 'the books');
  await p.tap('#navToggle'); await sleep(600); shot('12-ledger-more-sheet');
  const open = "!!document.querySelector('.shell.nav-open,dialog[open],#modal:not([hidden]),#phMore:not([hidden])')";
  need(await p.ev(open), 'More did not open');
  await back(); need(inFront(), 'Back left the app with a sheet open');
  need(!await p.ev(open), 'Back did not close the More screen');
  await p.tap('#navAdd'); await back(); need(inFront() && await p.ev("!document.getElementById('phSheet')?.open&&!document.querySelector('dialog[open]')"), 'Back did not close the add sheet');
  const notes = [];
  for (let i = 0; i < 6 && !atHome(); i++) { await back(); need(inFront(), 'Back left the app before Home'); notes.push((await p.url()).replace('https://trivedipos.com', '')); }
  need(atHome(), 'never got Home: ' + notes.join(' '));
  await back(2500); need(!inFront(), 'Back on Home did not leave the app');
  await launch(); need(atHome(), 'coming back did not show Home');
});

await check('Back closes a PdfStudio document, then Home', async () => {
  sh('am start -n com.trivedipos.sender/.Send --es what pdf --es to OpenInPdf'); await sleep(2500);
  const p = await page(PDF);
  await p.until("!!document.querySelector('#mdocShare')?.offsetParent", 'the shared PDF open in the editor', 30000); await sleep(1500); shot('13-pdf-shared-in');
  await back(2000); need(inFront(), 'Back left the app'); 
  need(!await p.ev("/1 page/.test(document.querySelector('#mdocName')?.offsetParent?document.querySelector('#mdocName').innerText:'')"), 'the document did not close');
});

await check('share a PDF into PdfStudio, Open with a PDF', async () => {
  sh('am start -n com.trivedipos.sender/.Send --es what view-pdf --es to OpenInPdf'); await sleep(2500);
  const p = await page(PDF);
  await p.until("!!document.querySelector('#mdocShare')?.offsetParent&&/opened-doc/.test(document.querySelector('#mdocName').innerText)", 'the opened PDF in the editor', 30000);
  await sleep(1200); shot('13b-pdf-opened');
});

await check('share OUT of a PDF opens the phone share list', async () => {
  const p = await page(PDF);
  await p.tap('#mdocShare'); await sleep(1500);
  const inSheet = await p.ev("(()=>{const b=[...document.querySelectorAll('button')].filter(e=>e.offsetParent&&/^\\s*(share|send)/i.test(e.innerText)&&e.id!=='mdocShare');return b.length?(b[0].setAttribute('data-t','1'),b[0].innerText):''})()");
  if (inFront() && inSheet) await p.tap('[data-t="1"]');
  await wait(() => !inFront() || find(/Sharing|Quick Share|Share/), 'the share list', 15000); shot('14-share-out');
  await back(2000); need(inFront(), 'did not come back');
});

await check('Save a PDF to Downloads from PdfStudio', async () => {
  const p = await page(PDF);
  sh('rm -f /sdcard/Download/shared-doc* /sdcard/Download/saved-from-test*');
  await p.ev("window.PdfAndroid.saveFile('saved-from-test.pdf', btoa('%PDF-1.4 made up'))");
  await see('Saved to Downloads', 10000); shot('15-saved-bar');
  await wait(() => /saved-from-test.*\.pdf/.test(sh('ls /sdcard/Download')), 'the file', 10000);
});

await check('download a backup file from Ledger Desk (.json and .ldbackup)', async () => {
  const p = await openApp('Ledger Desk');
  await unlockIfAsked(p);
  await p.ev("ledgerDeskApp.go('settings')");
  await p.tap('[data-act="backup"]');
  await wait(() => /LedgerDesk-backup-.*\.json/.test(sh('ls /sdcard/Download')), 'the .json backup', 15000);
  await p.ev("(()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['LEDGERDESK-BACKUP-2'],{type:'application/octet-stream'}));a.download='LedgerDesk-backup-Sample Bakery With A Long Name-2026-12-22.ldbackup';a.click()})()");
  await wait(() => /\.ldbackup$/m.test(sh('ls /sdcard/Download')), 'the .ldbackup file', 15000);
  return sh('ls /sdcard/Download | grep -i backup').trim().replace(/\n/g, ' ; ');
});

await check('choose a file on a page (Ledger Desk CSV import)', async () => {
  const p = await openApp('Ledger Desk');
  await unlockIfAsked(p);
  await p.ev("ledgerDeskApp.go('import')");
  await p.tap('label[for="csvIn"]'); await sleep(1500); shot('16-file-chooser');
  await tap('Sample picker', 15000);
  await p.until("/picked-|Sample Flour Mill/.test(document.body.innerText)", 'the file in the page', 20000); await sleep(800); shot('17-csv-imported');
});

await check('attach a file in TrivediAI (chooser with camera permission)', async () => {
  const p = await openApp('TrivediAI');
  await p.until("!!document.getElementById('clip')", 'the chat');
  await p.tap('#clip'); await sleep(1000);
  if (!find(/While using the app|Sample picker/)) { const item = await p.ev("(()=>{const all=[...document.querySelectorAll('button,label')].filter(e=>e.offsetParent&&e.id!=='clip'),b=all.find(e=>e.matches('[data-lkpick=files]'))||all.find(e=>/file|document|photo/i.test(e.innerText));return b?(b.setAttribute('data-t','1'),b.innerText):''})()"); if (item) await p.tap('[data-t="1"]'); }
  const allow = find(/While using the app|^Allow$/); if (allow) { tapNode(allow); await sleep(1500); }
  await tap('Sample picker', 15000);
  await p.until("/picked-/.test(document.body.innerText)", 'the attachment', 20000); shot('18-ai-attached');
});

await check('the camera opens from a page and closing it leaves the page working', async () => {
  const p = await openApp('TrivediAI');
  await p.ev("(()=>{const i=document.getElementById('cam');i.setAttribute('data-t','2');i.style.cssText='position:fixed;left:40px;top:200px;width:200px;height:60px;z-index:99999;display:block;opacity:1';i.hidden=false})()");
  await p.tap('#cam');
  const allow = find(/While using the app|^Allow$/); if (allow) { tapNode(allow); await sleep(1500); }
  await wait(() => /camera/i.test(resumed()), 'the camera app', 20000); await sleep(3000); shot('19-camera');
  const shutter = find(/^(Shutter|Take photo|Capture)/i); if (shutter) { tapNode(shutter); await sleep(3000); const done = find(/^(Done|OK|Accept|Confirm)$|^Done/i); if (done) { tapNode(done); await sleep(3000); } }
  let took = inFront();
  for (let i = 0; i < 4 && !inFront(); i++) await back(2000);
  need(inFront(), 'did not come back from the camera');
  await sleep(2500); closeMessage(); await sleep(800);
  const q = await page(AI);
  await q.ev("(()=>{const i=document.getElementById('cam');i.style.cssText='';i.hidden=true})()");
  await sleep(1500);
  return took ? 'photo taken; page said: ' + (messages.join(' ') || 'nothing') : 'camera opened, closed without a photo';
});

await check('PdfStudio scan asks for the camera and shows the scanner', async () => {
  await home(); await tap('Scan to PDF');
  const p = await page(PDF);
  const allow = await wait(() => find(/While using the app|^Allow$/), 'the question', 6000).catch(() => null);
  if (allow) { tapNode(allow); await sleep(2500); }
  await sleep(2000); shot('20-scan-to-pdf'); need(inFront() || /camera/i.test(resumed()), 'left the app');
  for (let i = 0; i < 3 && !inFront(); i++) await back(2000);
  await back(1500);
  return (await p.text()).replace(/\s+/g, ' ').slice(0, 120);
});

await check('shortcut Scan a receipt', async () => {
  await home(); await tap('Scan a receipt');
  const p = await page(BOOKS);
  await p.until("!!document.getElementById('ulPw')||!!document.getElementById('scanCamera')", 'the scan screen or the unlock box');
  if (await p.ev("!!document.getElementById('ulPw')")) { await p.type('#ulPw', PASSWORD); await p.ev("document.getElementById('ulGo').click()"); }
  await p.until("/receipt|bill/i.test(document.body.innerText)&&!!document.getElementById('scanCamera')", 'the scan screen'); await sleep(1000); shot('21-scan-receipt');
});

await check('shortcut Ask TrivediAI: new chat, keyboard up, composer above it', async () => {
  await home(); await tap('Ask TrivediAI');
  const p = await page(AI);
  await wait(ime, 'the keyboard', 8000).catch(async () => { await p.tap('#q'); await wait(ime, 'the keyboard', 8000); });
  await sleep(1500); shot('22-ask-keyboard');
  const m = await p.ev("(()=>{const r=document.getElementById('send').getBoundingClientRect(),q=document.getElementById('q').getBoundingClientRect();return{send:r.bottom,q:q.bottom,qt:q.top,vh:visualViewport.height}})()");
  need(m.qt >= 0 && m.send <= m.vh + 1 && m.q <= m.vh + 1, 'the message box is covered: ' + JSON.stringify(m));
  await back(1200);
  return JSON.stringify(m);
});

await check('share text, a link, one photo and several photos into TrivediAI', async () => {
  const got = [];
  for (const [what, words, files] of [['text', 'Words shared from another app', 0], ['link', 'https://example.com/a-shared-page', 0], ['photo', '', 1], ['photos', '', 3]]) {
    const p = await openApp('TrivediAI');
    await p.until('!!(window.trivediAI&&trivediAI.shareIn)', 'the page’s share hook');
    // note what the app hands the page
    await p.ev("(()=>{window.__got=null;if(!trivediAI.__t){const o=trivediAI.shareIn.bind(trivediAI);trivediAI.shareIn=(t,f)=>{window.__got={text:t,files:(f||[]).map(x=>({name:x.name,size:(x.b64||'').length}))};return o(t,f)};trivediAI.__t=1}})()");
    await home();
    sh(`am start -n com.trivedipos.sender/.Send --es what ${what} --es to ShareToAi`); await sleep(4000);
    if (closeMessage()) await sleep(1000);
    const q = await page(AI);
    const g = await q.until('window.__got', 'the shared ' + what, 30000);
    need(g.files.length === files && g.files.every(f => f.size > 1000), what + ': the page got ' + JSON.stringify(g));
    if (words) await q.until(`document.getElementById('q').value.includes(${JSON.stringify(words)})`, 'the words in the message box');
    await sleep(800); if (closeMessage()) await sleep(800); shot('23-shared-' + what); got.push(what);
    await q.ev("(()=>{const i=document.getElementById('q');i.value='';i.dispatchEvent(new Event('input'))})()");
  }
  return got.join(', ') + (messages.some(m => /picture reader/.test(m)) ? ' (the pretend AI computer cannot read pictures; the page said so)' : '');
});

await check('the share list of the phone offers TrivediAI and PdfStudio', async () => {
  const q = t => sh(`cmd package query-activities --brief -a ${t}`);
  const img = q('android.intent.action.SEND -t image/jpeg'), txt = q('android.intent.action.SEND -t text/plain'), many = q('android.intent.action.SEND_MULTIPLE -t image/jpeg');
  need(img.includes('ShareToAi') && img.includes('OpenInPdf') && txt.includes('ShareToAi') && many.includes('ShareToAi'), 'missing: ' + img + txt + many);
});

await check('links: privacy and delete-account stay inside; mail, phone and other sites go outside', async () => {
  const notes = [];
  for (const [href, inside] of [['/trivedi-privacy', true], ['mailto:someone@example.com', false], ['tel:5550100', false], ['https://example.com/', false], ['/hotel/', false]]) {
    const p = await openApp('TrivediAI');
    sh('log -t E2ELINK "link"');
    await p.ev(`(()=>{let a=document.getElementById('__t');if(!a){a=document.createElement('a');a.id='__t';document.body.appendChild(a)}a.href=${JSON.stringify(href)};a.textContent='TEST LINK';a.style.cssText='position:fixed;left:40px;top:300px;z-index:99999;background:#fff;color:#000;padding:20px;display:block'})()`);
    await p.tap('#__t'); await sleep(2500);
    const front = resumed(), toast = /ACTION_VIEW|act=android.intent.action.(VIEW|DIAL|SENDTO)/.test(sh('logcat -d -s ActivityTaskManager:I E2ELINK:I').split('E2ELINK').pop());
    if (inside) { need(front === P, href + ' left the app'); await see('Privacy', 10000); shot('24-privacy-inside'); await back(2000); need(await page(AI), 'did not come back'); }
    else { need(front !== P || toast || /mailto/.test(href), href + ' stayed inside: ' + front); notes.push(href + ' -> ' + (front === P ? (toast ? 'asked the phone' : 'no app on the test phone') : front)); }
    for (let i = 0; i < 4 && !inFront(); i++) await back(1500);
    if (!inFront()) await launch();
    await p.ev("document.getElementById('__t')?.remove()").catch(() => {});
  }
  return notes.join('; ');
});

await check('microphone: asks permission only when the button is pressed', async () => {
  sh(`pm revoke ${P} android.permission.RECORD_AUDIO`); await sleep(1000);
  await launch();
  const s = find('Sign in'); void s;
  const p = await openApp('TrivediAI');
  const shown = await p.ev("(()=>{const m=document.getElementById('mic');return !!(m&&m.offsetParent)})()");
  if (!shown) return 'NOT TESTABLE: the test phone has no speech recognition, so the page hides the mic';
  need(!find(/While using the app/), 'asked before the button was pressed');
  await p.tap('#mic');
  await see(/While using the app|Only this time/, 15000); shot('25-mic-question');
  await tap(/Don.t allow/); await sleep(800); shot('26-mic-denied');
  need(inFront(), 'left the app');
  need(!find('OK'), 'the page showed a browser message about the microphone');
});

await check('rotate in each app: nothing is lost and the bars fit the new shape', async () => {
  const notes = [];
  for (const [name, re] of [['Ledger Desk', BOOKS], ['PdfStudio', PDF], ['TrivediAI', AI]]) {
    const p = await openApp(name);
    await p.ev("window.__mark=1");
    sh('wm user-rotation lock 1'); await sleep(3500); shot('27-landscape-' + name.split(' ')[0]);
    const q = await page(re);
    need(await q.ev('window.__mark===1'), name + ' was reloaded');
    const l = ui(), tabs = l.some(n => n['content-desc'] === 'Home'), row = l.some(n => /^Apps\. Switch/.test(n['content-desc']));
    notes.push(name + ': ' + (tabs ? 'tabs' : row ? 'Apps row' : 'NO SWITCHER'));
    sh('wm user-rotation lock 0'); await sleep(3000);
    need(tabs && !row, name + ' landscape (wider than 760) should show the tabs, shows ' + (row ? 'the Apps row' : 'nothing'));
    if (name === 'TrivediAI' && await q.ev(OWN_APPS)) { await wait(() => !find(/^Apps\. Switch/), 'TrivediAI upright again: the Apps row to go (its own tabs have Apps)', 8000); notes.push('TrivediAI upright: its own Apps button'); }
    else need(find(/^Apps\. Switch/), name + ' upright again has no Apps row');
  }
  await home(); sh('wm user-rotation lock 1'); await sleep(3000); shot('28-home-landscape');
  const rows = ['Ledger Desk', 'Ask TrivediAI'].map(w => find(w)); sh('wm user-rotation lock 0'); await sleep(2500);
  need(rows[0] && rows[1] && rows[1].x1 > rows[0].x1 + 200, 'Home does not use two columns when wide');
  return notes.join('; ');
});

await check('to the background and back: same screen, not reloaded', async () => {
  const p = await openApp('TrivediAI'); await p.ev("window.__mark=2");
  await key(3, 3000); await launch();
  need(await (await page(AI)).ev('window.__mark===2'), 'the page was reloaded');
});

await check('Android closes the app in the background: it comes back where the person was', async () => {
  await openApp('PdfStudio');
  await key(3, 3000); sh('am kill ' + P); await sleep(1500);
  need(!sh('pidof ' + P).trim(), 'the process was not closed');
  await launch(4000);
  await page(PDF, 30000); shot('29-restored');
});

await check('session ended: sign-in screen, then back to where the person was', async () => {
  await openApp('TrivediAI'); 
  await switcher('PdfStudio'); await page(PDF);
  await switcher('TrivediAI'); await page(AI);
  control('expire?user=' + USERS.sam);
  await key(3, 62000); await launch(3000);
  await page(SIGNIN, 30000); await sleep(1500); shot('30-session-ended');
  await signIn(USERS.sam);
  await page(AI, 30000); shot('31-back-where-i-was');
});

await check('no internet while using: a plain screen, and Try again brings the page back', async () => {
  await home();
  const p = await openApp('TrivediAI'); void p;
  sh('svc wifi disable'); sh('svc data disable'); await sleep(3000);
  await switcher(/Account and settings|^More$/).catch(() => {});
  const r = find('Reload this page'); need(r, 'no Reload in the menu'); tapNode(r); await sleep(4000); shot('32-offline-page');
  const offline = find(/You.re offline|not answering/), own = await (await page(AI, 8000).catch(() => null))?.text().catch(() => '');
  sh('svc wifi enable'); sh('svc data enable'); await sleep(8000);
  need(offline || /offline|connection/i.test(own || ''), 'nothing says there is no internet');
  if (offline) { await tap('Try again'); await page(AI, 30000); await sleep(1500); shot('33-back-online'); need(!find(/You.re offline/), 'the message stayed'); }
  return offline ? 'the app’s own screen' : 'the page’s offline copy';
});

await check('start with no internet', async () => {
  sh('am force-stop ' + P); sh('svc wifi disable'); sh('svc data disable'); await sleep(3000);
  await launch(12000); shot('34-offline-start');
  const note = find(/You.re offline/);
  await tap('PdfStudio').catch(() => {}); await sleep(3000); shot('35-offline-open');
  const inApp = find(/You.re offline|not answering/);
  sh('svc wifi enable'); sh('svc data enable'); await sleep(8000);
  need(note, 'Home did not say there is no internet');
  if (inApp) { const t = find('Try again'); if (t) tapNode(t); await page(PDF, 30000); }
  await home();
});

await check('the website is down (error from the server)', async () => {
  sh('am force-stop ' + P); await launch(5000); await seeHome(20000);
  control('down?on=1');
  await tap('TrivediAI'); await sleep(4000); shot('36-server-down');
  const msg = find('trivedipos.com is not answering');
  control('down?on=0');
  need(msg, 'no message');
  await tap('Try again'); await page(AI, 30000);
});

await check('opened from the app list: Back on Home only hides the app, Ledger Desk stays unlocked', async () => {
  const fromAppList = async () => {
    await key(3, 1500);
    sh('input swipe 540 1900 540 400 200'); await sleep(1500);
    const icon = await wait(() => ui().find(n => n.package !== P && (n.text === 'Trivedi' || n['content-desc'] === 'Trivedi')), 'the Trivedi icon in the app list', 10000);
    tapNode(icon); await sleep(3000);
  };
  sh('am force-stop ' + P); await fromAppList(); await seeHome(20000);
  await tap('Ledger Desk'); await unlockIfAsked(await page(BOOKS));
  await home(); await back(2500); need(!inFront(), 'Back on Home did not leave the app');
  await fromAppList(); await seeHome(10000); await tap('Ledger Desk'); await sleep(2000);
  const p = await page(BOOKS);
  need(await p.ev("!!(window.ledgerDeskApp&&ledgerDeskApp.S)&&!document.getElementById('ulPw')"), 'Ledger Desk asked for the password again');
});

await check('TalkBack: every native button and row has words', async () => {
  const bad = [];
  const scan = where => { const l = ui().filter(n => n.package === P && !/webkit|EditText/i.test(n.class)); for (const n of l) if ((n.clickable === 'true' || n.focusable === 'true') && !n.text && !n['content-desc']) { const inside = l.some(m => m !== n && (m.text || m['content-desc']) && m.x1 >= n.x1 && m.x2 <= n.x2 && m.y1 >= n.y1 && m.y2 <= n.y2); if (!inside && !/ScrollView|SwipeRefresh|ViewGroup/.test(n.class)) bad.push(where + ': ' + n.class + ' ' + n.bounds); } };
  await home(); scan('home');
  await tap('Account, settings and sign out'); scan('menu'); await back();
  await openApp('TrivediAI'); scan('app'); await switcher(); scan('apps sheet'); await back();
  need(!bad.length, bad.join(' | '));
});

await check('dark bars and no white flash between the dark screens', async () => {
  await home();
  sh('screenrecord --time-limit 14 --size 540x1200 /sdcard/flash.mp4 >/dev/null 2>&1 &');
  sh('settings put global window_animation_scale 1');
  await sleep(1500); await tap('PdfStudio'); await sleep(1200); await switcher('TrivediAI'); await sleep(1000); await switcher('Home'); await tap('TrivediAI'); await sleep(8000);
  sh('settings put global window_animation_scale 0');
  adb('pull', '/sdcard/flash.mp4', `${OUT}/flash.mp4`);
  const y = execFileSync('ffmpeg', ['-v', 'error', '-i', `${OUT}/flash.mp4`, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-']).toString();
  const l = [...y.matchAll(/YAVG=([\d.]+)/g)].map(m => +m[1]); fs.unlinkSync(`${OUT}/flash.mp4`);
  need(l.length > 10, 'no frames'); need(Math.max(...l) < 120, 'a bright frame (brightness ' + Math.max(...l) + ' of 255)');
  return l.length + ' frames, brightest ' + Math.max(...l);
});

await check('large text 1.3 and 2.0', async () => {
  const notes = [];
  for (const scale of ['1.3', '2.0']) {
    sh('settings put system font_scale 1.0'); await launch(); await home();
    await openApp('TrivediAI'); await home();
    sh('settings put system font_scale ' + scale); await sleep(4000);
    const t = scale.replace('.', '');
    shot(`37-text${t}-home-live`);
    sh('am force-stop ' + P); await launch(6000); await seeHome(20000); await sleep(1500); shot(`38-text${t}-home`);
    await tap('Account, settings and sign out'); shot(`39-text${t}-menu`);
    for (const w of ['My account', 'Sign out']) if (!find(w)) { sh('input swipe 500 1800 500 600 300'); await sleep(900); need(find(w), scale + ': ' + w + ' cannot be reached in the menu'); }
    await back();
    for (const [n, k] of [['Ledger Desk', 'ledger'], ['PdfStudio', 'pdf'], ['TrivediAI', 'ai']]) {
      await home(); if (!find(n)) sh('input swipe 500 1800 500 600 300');
      const p = await openApp(n); if (n === 'Ledger Desk' && await p.ev("!!document.getElementById('pw')")) { notes.push('ledger asks password after restart'); continue; }
      await sleep(2500); shot(`40-text${t}-${k}`);
      const wide = await p.ev('document.documentElement.scrollWidth-innerWidth'); if (wide > 2) notes.push(`${n} at ${scale} is ${wide}px wider than the screen`);
    }
  }
  sh('settings put system font_scale 1.0'); await sleep(2000);
  return notes.join('; ');
});

await check('tablet', async () => {
  sh('wm size 1600x2560'); sh('wm density 320'); await sleep(5000);
  sh('am force-stop ' + P); await launch(6000); await seeHome(20000); shot('41-tablet-home');
  for (const [n, k] of [['TrivediAI', 'ai'], ['PdfStudio', 'pdf']]) { await tap(n); await sleep(5000); need(find('Home') && find(/Account, settings and sign out/), 'no tabs'); shot(`42-tablet-${k}`); await tap('Home'); }
  sh('wm size reset'); sh('wm density reset'); await sleep(4000);
});

await check('sign out: sign-in screen, the session is gone', async () => {
  sh('am force-stop ' + P); await launch(5000);
  await signOut(); shot('43-signed-out');
  need(/"sessions":0/.test(control('user?user=' + USERS.sam)), 'the session is still on the website: ' + control('user?user=' + USERS.sam));
  sh('am force-stop ' + P); await launch(5000); await page(SIGNIN);
});

await check('delete account (a made-up login), then the app is signed out', async () => {
  await signIn(USERS.drew); await seeHome(30000);
  await menu('Delete my account');
  const p = await page(/\/delete-account/);
  await p.until("/Delete my account now/.test(document.body.innerText)", 'the page'); await sleep(800); shot('44-delete-account');
  await p.tap('js:[...document.querySelectorAll("button")].find(b=>b.textContent==="Continue")');
  const word = await p.until("(/Type (\\S+) to confirm/.exec(document.body.innerText)||[])[1]", 'the confirm word');
  await p.type('input[name=password]', PASSWORD); await p.type('input[name=confirm]', word);
  // put the keyboard away first: while it slides up the button moves and the finger tap missed it (seen on main too, Dec 22)
  await p.ev('document.activeElement.blur()'); await wait(async () => !ime(), 'the keyboard to close', 10000).catch(() => {}); await sleep(1500);
  await p.tap('form button[type=submit]');
  await p.until("/has been deleted/.test(document.body.innerText)", 'deleted', 30000); shot('45-deleted');
  need(/"exists":false/.test(control('user?user=' + USERS.drew)), 'still there');
  await sleep(500);
  if (find(/^Back$/)) await tap(/^Back$/);
  await page(SIGNIN, 25000); await sleep(1500); shot('46-after-delete');
});

await check('release build (R8): signs in, opens the three apps, no test-only doors', async () => {
  if (!RELEASE) return 'no release apk given';
  adb('uninstall', P); adb('install', RELEASE); sh(`pm grant ${P} android.permission.POST_NOTIFICATIONS`);
  sh(`am start -n ${P}/.MainActivity --ez demo true --es screen home`);
  await see('Privacy and delete account', 40000);
  need(!find(HOME_WORDS), 'the release build showed the demo screens');
  const fields = await wait(() => { const l = ui().filter(n => /EditText/.test(n.class)); return l.length >= 2 ? l : null; }, 'the sign-in fields', 30000);
  tapNode(fields[0]); await sleep(1500); sh('input text ' + USERS.sam);
  if (ime()) await back(1500);
  tapNode(ui().filter(n => /EditText/.test(n.class))[1]); await sleep(1500); sh(`input text '${PASSWORD.replace(/ /g, '%s')}'`);
  if (ime()) await back(1500);
  await tap(/^Sign in$/);
  await seeHome(30000); await sleep(1500); shot('50-release-home');
  for (const [n, words, k] of [['Ledger Desk', /Chart of Accounts|Dashboard/, 'ledger'], ['PdfStudio', /^Scan$|Open a PDF/, 'pdf'], ['TrivediAI', /New chat|TrivediAI/, 'ai']]) {
    await home(); await tap(n); await see(words, 30000); await sleep(2000); shot('51-release-' + k);
  }
  // (this test phone lets every app's pages be inspected, so ask the installed package instead)
  need(!/pkgFlags=\[[^\]]*DEBUGGABLE/.test(sh('dumpsys package ' + P)), 'the release build is debuggable');
});

// ------------------------------------------------------------------ the end
const log = sh('logcat -d');
console.log('---- what happened to the screens\n' + log.split('\n').filter(l => /TrivediSuite: (life|test:)|TrivediSuite {0,}: (life|test:)/.test(l)).map(l => l.slice(6, 18) + ' ' + l.split(/TrivediSuite\s*: /)[1]).join('\n'));
const crashes = log.split('\n').filter(l => /AndroidRuntime.*Process: com\.trivedipos\.suite|ANR in com\.trivedipos\.suite/.test(l));
if (crashes.length) { results.push(['FAIL', 'no crashes', crashes[0]]); console.log(sh('logcat -d | grep -A30 "FATAL EXCEPTION" | head -60')); }
fs.writeFileSync(`${OUT}/results.txt`, results.map(r => r.join(' | ')).join('\n') + '\n');
console.log('\n==== RESULTS ====\n' + results.map(r => r.join(' | ')).join('\n'));
process.exit(results.some(r => r[0] === 'FAIL') ? 1 : 0);
