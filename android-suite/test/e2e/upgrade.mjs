// The upgrade a person gets from Google Play: the separate TrivediAI app (built from android-trivediai) is installed and signed in,
// then the Trivedi build with the same app id and the same key is installed over it (adb install -r). Run by run.sh with E2E=upgrade,
// with OLD_APK and NEW_APK set. Both are release builds; the test phone image allows reading their web pages and files.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { PASSWORD, USERS } from './site.mjs';

const P = 'com.trivedipos.trivediai', OLD = process.env.OLD_APK, NEW = process.env.NEW_APK, SENDER = process.argv[3], OUT = 'out';
const DATA = `/data/data/${P}`;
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
const results = [];
async function check(name, fn) {
  try { const note = await fn(); results.push(['PASS', name, note || '']); }
  catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); shot('fail-' + name.replace(/\W+/g, '-').slice(0, 50)); try { console.log('screen words: ' + ui().map(n => n.text || n['content-desc']).filter(Boolean).slice(0, 40).join(' | ').slice(0, 900)); } catch (x) { /* none */ } }
  console.log(results[results.length - 1].join(' '));
}
const need = (c, m) => { if (!c) throw new Error(m); };
const HOME_WORDS = /^(Good (morning|afternoon|evening)).*/;
const info = () => sh(`dumpsys package ${P}`);
const version = () => [/versionCode=(\d+)/.exec(info())?.[1], /versionName=(\S+)/.exec(info())?.[1]].join(' ');
const granted = p => new RegExp(`${p}: granted=true`).test(info());
const exists = f => sh(`test -e ${f} && echo yes`).includes('yes');
const read = f => sh(`cat ${f} 2>/dev/null`);
const launcher = () => sh(`cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${P}`).trim().split('\n').pop();
const icon = () => sh(`monkey -p ${P} -c android.intent.category.LAUNCHER 1`);   // like tapping the icon
// Dec 30 2026: TrivediAI's own page greets the same way on a phone ("Good morning, Sam"), so the greeting alone no longer means Home (same as e2e.mjs).
const atHome = (l = ui()) => l.some(n => says(n, HOME_WORDS)) && l.some(n => n['content-desc'] === 'Account, settings and sign out') && !l.some(n => n['content-desc'] === 'Home');
// TrivediAI on a phone has its own tabs with "Apps" at the end, and the app then shows no row of its own.
const AI_ANY = /trivedipos\.com\/ai\//, OWN_APPS = "!!document.querySelector('.lktabs [data-lkapps]')&&(document.documentElement.classList.contains('ph')||matchMedia('(max-width:600px)').matches)";
async function pageApps() {
  try {
    if (!(await targets()).some(t => AI_ANY.test(t.url) && t.d.visible && t.d.attached !== false)) return null;
    const p = await page(AI_ANY, 6000);
    return await p.ev(OWN_APPS) ? p : null;
  } catch (e) { return null; }
}
async function home() {
  for (let i = 0; i < 6; i++) {
    if (!inFront()) { icon(); await sleep(2500); }
    const l = ui();
    if (atHome(l)) return;
    const row = l.find(n => says(n, /^Apps\. Switch to Home/));
    if (row) { tapNode(row); await sleep(900); const h = find('Home'); if (h) { tapNode(h); await sleep(900); continue; } }
    const own = await pageApps();   // TrivediAI's own "Apps" button, when the app shows no row
    if (own) { await own.tap('.lktabs [data-lkapps]'); const h = find('Home'); if (h) { tapNode(h); await sleep(900); continue; } }
    sh('input keyevent 4'); await sleep(1200);
  }
  await wait(() => atHome(), 'Home', 3000);
}
/** Put a file into the app's own folder (test phone is rooted), owned by the app. */
function seed(path, content) {
  const uid = sh(`stat -c %u ${DATA}`).trim();
  fs.writeFileSync('seed.tmp', content); adb('push', 'seed.tmp', '/data/local/tmp/seed.tmp');
  const dir = path.slice(0, path.lastIndexOf('/'));
  sh(`mkdir -p ${dir} && cp /data/local/tmp/seed.tmp ${path} && chown -R ${uid}:${uid} ${dir} && restorecon -R ${dir}`);
}
const OLD_PREFS = `<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map>
  <string name="micLang">gu-IN</string>
  <boolean name="showCode" value="true" />
  <boolean name="spellFix" value="false" />
  <string name="appsOff">hotel,office</string>
  <set name="spellKeep"><string>kemcho</string></set>
  <string name="jobs">[{"job":"upgradetestjob","mode":"video","state":"running"}]</string>
</map>
`;

sh('settings put global hide_error_dialogs 1');
sh('settings put global window_animation_scale 0');
try { adb('uninstall', P); } catch (e) { /* not there */ }
adb('logcat', '-G', '16M'); adb('logcat', '-c');
adb('install', '-r', SENDER);

let before = '';
await check('the old TrivediAI app installs and signs in', async () => {
  adb('install', OLD);
  sh(`pm grant ${P} android.permission.POST_NOTIFICATIONS`); sh(`pm grant ${P} android.permission.RECORD_AUDIO`);
  icon();
  await tap('Sign in with your Trivedi account', 60000);
  const s = await page(SIGNIN, 60000);
  await s.until("!!document.getElementById('pw')", 'the password box');
  await s.type('#user', USERS.sam); await s.type('#pw', PASSWORD);
  await s.tap('#go');
  await wait(() => !find('Sign in') && !find(/^Sign in with your Trivedi/) && !find('Loading') && inFront(), 'the chat screen', 60000);
  await sleep(5000); shot('u1-old-app-signed-in');
  need(!find(/not turned on/), 'no TrivediAI for this login');
  need(launcher() === `${P}/.MainActivity`, 'old launcher entry: ' + launcher());
  before = version();
  return 'version ' + before;
});

await check('what the old app keeps: settings, an unfinished video, temporary files', async () => {
  await key(3, 3000); sh('am kill ' + P); await sleep(1500);   // killed, not "force stopped" (a stopped app gets no update message)
  seed(`${DATA}/shared_prefs/tai.xml`, OLD_PREFS);
  seed(`${DATA}/cache/cam/photo-1.jpg`, 'x');
  need(exists(`${DATA}/app_webview`), 'no web view folder');
  return 'WorkManager database there: ' + exists(`${DATA}/no_backup/androidx.work.workdb`);
});

await check('the Trivedi build installs over it, same id and key, higher version', async () => {
  control('down?on=1');   // so the unfinished video is still unfinished when it is first asked about
  adb('install', '-r', NEW);
  await sleep(8000);
  const after = version();
  need(+after.split(' ')[0] > +before.split(' ')[0], `version did not go up: ${before} -> ${after}`);
  return `${before} -> ${after}`;
});

await check('right after the update, before it is opened: old data taken over, old background work gone', async () => {
  need(!exists(`${DATA}/shared_prefs/tai.xml`), 'old settings file still there');
  need(!exists(`${DATA}/cache/cam`), 'old camera files still there');
  need(!exists(`${DATA}/no_backup/androidx.work.workdb`), 'WorkManager database still there');
  need(read(`${DATA}/shared_prefs/suite-jobs.xml`).includes('upgradetestjob'), 'the unfinished video was not taken over: ' + read(`${DATA}/shared_prefs/suite-jobs.xml`));
  const jobs = sh('dumpsys jobscheduler').split('\n').filter(l => l.includes(P));
  need(!jobs.some(l => /androidx\.work/.test(l)), 'old jobs left: ' + jobs.join(' / ').slice(0, 300));
  need(jobs.some(l => /com\.trivedipos\.suite\.Jobs/.test(l)), 'the check for the video is not scheduled');
  control('down?on=0');
});

await check('the home-screen icon keeps working (same activity name), one launcher entry', async () => {
  need(launcher() === `${P}/${P}.MainActivity` || launcher() === `${P}/.MainActivity`, 'launcher is now ' + launcher());
  const all = sh('cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER').split('\n').filter(l => l.trim().startsWith(P + '/'));
  need(all.length === 1, 'launcher entries: ' + all.join(','));
  return launcher();
});

await check('opens on Home, still signed in, with all three apps', async () => {
  icon();
  await see(HOME_WORDS, 40000); await sleep(2500); shot('u2-home-after-update');
  for (const w of ['Ledger Desk', 'PdfStudio', 'TrivediAI']) need(find(w), 'Home has no ' + w);
  need(!find('Privacy and delete account'), 'the sign-in screen is showing');
});

await check('permissions and the notice channel carry over', async () => {
  need(granted('android.permission.POST_NOTIFICATIONS'), 'notifications no longer allowed');
  need(granted('android.permission.RECORD_AUDIO'), 'microphone no longer allowed');
  need(/done/.test(sh(`dumpsys notification | grep -A40 "${P}"`)), 'no "done" channel');
});

await check('TrivediAI is signed in and has the old switches', async () => {
  await home(); await tap('TrivediAI');
  const p = await page(AI);
  await p.until("!!document.getElementById('q')&&/Sam/.test(document.body.innerText)", 'the chat', 30000); await sleep(1500); shot('u3-trivediai');
  const got = await p.ev("JSON.stringify(['tai.showCode','tai.micLang','tai.spell.on','tai.spell.keep','tai.apps.off'].map(k=>localStorage.getItem(k)))");
  need(got === JSON.stringify(['1', 'gu-IN', '0', '["kemcho"]', '["hotel","office"]']), 'switches: ' + got);
  return got;
});

await check('PdfStudio is signed in, and sharing out works (the app’s file provider under the old name)', async () => {
  await home(); await tap('PdfStudio');
  const p = await page(PDF);
  await p.until("/Scan/.test(document.body.innerText)&&!/Sign in/.test(document.title)", 'PdfStudio', 30000); await sleep(1500); shot('u4-pdfstudio');
  await p.ev("window.PdfAndroid.shareFile('from-test.pdf', btoa('%PDF-1.4 made up'))");
  await wait(() => !inFront(), 'the share list', 15000); shot('u5-share-out');
  await back(2000); need(inFront(), 'did not come back');
});

await check('Ledger Desk opens (books are locked with the password, which the old app never had)', async () => {
  await home(); await tap('Ledger Desk');
  const p = await page(BOOKS);
  await p.until("!!(window.ledgerDeskApp&&ledgerDeskApp.S)||!!document.getElementById('ulPw')||!!document.getElementById('pw')", 'the books or a password box', 30000);
  await sleep(1000); shot('u6-ledger');
  return await p.ev("!!document.getElementById('ulPw')||!!document.getElementById('pw')") ? 'asks for the password once' : 'open without a password';
});

await check('sharing a photo from another app reaches TrivediAI', async () => {
  await home(); await tap('TrivediAI');
  const p = await page(AI);
  await p.until('!!(window.trivediAI&&trivediAI.shareIn)', 'the page’s share hook');
  await p.ev("(()=>{window.__got=null;const o=trivediAI.shareIn.bind(trivediAI);trivediAI.shareIn=(t,f)=>{window.__got=(f||[]).length;return o(t,f)}})()");
  await home();
  sh(`am start -n com.trivedipos.sender/.Send --es what photo --es to ShareToAi --es pkg ${P}`); await sleep(4000);
  if (closeMessage()) await sleep(1000);
  const q = await page(AI);
  await q.until('window.__got===1', 'the shared photo', 30000); shot('u7-shared-in');
});

await check('closed and opened again: still signed in', async () => {
  sh('am force-stop ' + P); icon();
  await see(HOME_WORDS, 40000); shot('u8-reopened');
});

await check('a phone that had the old app but never signed in: the sign-in screen, cleanly', async () => {
  adb('uninstall', P); adb('install', OLD); icon();
  await see('Sign in with your Trivedi account', 60000); await key(3, 2000);
  adb('install', '-r', NEW); await sleep(3000); icon();
  const s = await page(SIGNIN, 60000);
  await s.until("!!document.getElementById('pw')", 'the password box'); await sleep(1500); shot('u9-signed-out-upgrade');
});

const log = sh('logcat -d');
const crashes = log.split('\n').filter(l => /AndroidRuntime.*Process: com\.trivedipos\.trivediai|ANR in com\.trivedipos\.trivediai/.test(l));
if (crashes.length) { results.push(['FAIL', 'no crashes', crashes[0]]); console.log(sh('logcat -d | grep -A30 "FATAL EXCEPTION" | head -60')); }
else results.push(['PASS', 'no crashes or "not responding"', '']);
fs.writeFileSync(`${OUT}/results.txt`, results.map(r => r.join(' | ')).join('\n') + '\n');
console.log('\n==== RESULTS ====\n' + results.map(r => r.join(' | ')).join('\n'));
process.exit(results.some(r => r[0] === 'FAIL') ? 1 : 0);
