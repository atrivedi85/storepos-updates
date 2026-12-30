'use strict';
// End-to-end test of the REAL TrivediAI Desktop app (real Electron window, real preload, real browser pane).
// No sign-in and no real account: the app is started with TAI_E2E=1, which makes the left side a small fake chat page
// served from memory under the real address https://trivedipos.com/ai/ (see test/e2e-hook.js). Nothing is sent to the internet by the test.
// Run: node test/e2e-electron.cjs            (Windows)      xvfb-run -a node test/e2e-electron.cjs --no-sandbox   (Linux)
// The test talks to the app through Electron's built-in inspector (--inspect), so it needs no extra packages (Node 22).
const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const electronExe = require('electron');

const PORT = 9341 + Math.floor(Math.random() * 200);
const results = [];   // {name, ok, detail}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let child, ws, nextId = 1; const pending = new Map(); let log = '';

function jpegWidth(buf) {   // width from the JPEG header (the SOFn marker)
  assert.ok(buf[0] === 0xFF && buf[1] === 0xD8, 'not a JPEG');
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const m = buf[i + 1]; if (m === 0xFF) { i++; continue; }
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  throw new Error('no size in JPEG');
}
async function connect() {
  for (let t = 0; t < 120; t++) {
    try { const j = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (j[0] && j[0].webSocketDebuggerUrl) { ws = new WebSocket(j[0].webSocketDebuggerUrl); break; } } catch (e) { /* not up yet */ }
    if (child.exitCode !== null) throw new Error('The app closed at start-up.\n' + log);
    await sleep(500);
  }
  if (!ws) throw new Error('Could not reach the app inspector.\n' + log);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('inspector socket error')); });
  ws.onmessage = ev => { const m = JSON.parse(ev.data); const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } };
}
// run code inside the app's main process; `code` is an async function body that returns something JSON-friendly
async function inApp(code) {
  const id = nextId++;
  const expr = `(async()=>{const E=globalThis.__e2e; const electron=process.mainModule?process.mainModule.require('electron'):require('electron'); ${code} })().then(v=>JSON.stringify(v===undefined?null:v))`;
  const r = await new Promise((res, rej) => { pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })); });
  if (r.exceptionDetails) throw new Error('in app: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
  return JSON.parse(r.result.value);
}
async function step(name, fn) {
  try { const detail = await fn(); results.push({ name, ok: true, detail: detail || '' }); console.log('PASS  ' + name + (detail ? '  (' + detail + ')' : '')); }
  catch (e) { results.push({ name, ok: false, detail: e.message }); console.log('FAIL  ' + name + '\n      ' + String(e.message).split('\n').join('\n      ')); }
}

const PAGE = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>E2E page</title>
<body style="margin:0;background:rgb(255,0,0)"><h1 id=msg style="margin:0">before</h1>
<button id=b style="font-size:24px;padding:10px 20px" onclick="document.getElementById('msg').textContent='clicked';localStorage.setItem('k','v1');document.getElementById('ls').textContent=localStorage.getItem('k')">Press me</button>
<p id=ls>-</p><p id=w></p><script>document.getElementById('w').textContent='script ran';</script></body>`;


// ---- icon-only menus (0.6.2): names for unnamed icons, numbered badges that never stay on the page, hover tooltips ----
// Kept in its own function so it merges cleanly with the other e2e parts.
const ICON_PAGE = `<!doctype html><meta charset=utf-8><title>icons</title><body style="margin:0;font:16px sans-serif">
<nav style="display:flex;gap:12px;padding:16px">
<button id=i1 data-testid="nav-dashboard" style="width:44px;height:44px"><svg width=20 height=20><circle cx=10 cy=10 r=8 /></svg></button>
<button id=i2 data-testid="nav-alarm-manager" aria-current="page" style="width:44px;height:44px"><svg width=20 height=20><rect width=18 height=18 /></svg></button>
<button id=i3 style="width:44px;height:44px" onmouseover="if(!document.getElementById('tip')){var t=document.createElement('div');t.id='tip';t.setAttribute('role','tooltip');t.textContent='Playback';t.style.cssText='position:fixed;left:200px;top:70px;background:#333;color:#fff;padding:4px 8px';document.body.appendChild(t)}" onmouseout="var t=document.getElementById('tip');if(t)t.remove()"><svg width=20 height=20><path d="M2 2h16v16z"/></svg></button>
<button id=i4 style="width:44px;height:44px" onmouseover="if(!document.getElementById('tip2')){var t=document.createElement('div');t.id='tip2';t.textContent='Detections';t.style.cssText='position:absolute;left:260px;top:70px;background:#333;color:#fff;padding:4px 8px';document.body.appendChild(t)}" onmouseout="var t=document.getElementById('tip2');if(t)t.remove()"><svg width=20 height=20><path d="M2 18h16L10 2z"/></svg></button>
</nav><h1 id=pg>Icon page</h1></body>`;
async function iconE2E(h) {
  const { step, inApp, pv, waitPane, sleep } = h;
  const paneJs = `const wc=E.pane.webContents; const {Pane}=process.mainModule.require(${JSON.stringify(path.join(__dirname, '..', 'lib', 'pane.js'))}); const p=new Pane(wc);`;
  let state = null;
  await step('icons: an icon-only menu gets names (data-testid) and the open one is marked current', async () => {
    assert.equal(await pv('Icon menu', ICON_PAGE), true); await waitPane(/^taipage:\/\//); await sleep(400);
    state = await inApp(`${paneJs} const s=await p.getState(); return {elements:s.elements, tooltip:s.tooltip}`);
    const e = state.elements.join('\n');
    assert.match(e, /\[1\] button \(icon: nav-dashboard\)/, e);
    assert.match(e, /\[2\] button \(icon: nav-alarm-manager\) current/, e);
    assert.match(e, /\[3\] button$/m, 'the tooltip-only icon has no name to give: ' + e);
    assert.equal(state.tooltip, '');
    return state.elements.length + ' items';
  });
  await step('icons: the screenshot is taken with numbered badges up, and none are left on the page afterwards (also after an error)', async () => {
    const r = await inApp(`${paneJs}
      await p.getState();
      const rect=()=>wc.executeJavaScript("JSON.stringify(document.getElementById('i1').getBoundingClientRect())");
      const before=await rect(); const seen=[]; const orig=wc.capturePage;
      wc.capturePage=async function(){ seen.push(await wc.executeJavaScript("(()=>{var o=document.getElementById('tai-marks-overlay');return o?{n:o.children.length,txt:[...o.children].map(c=>c.textContent).join(','),pe:getComputedStyle(o).pointerEvents,hit:(document.elementFromPoint(38,38).closest('button')||{}).id}:null})()")); return orig.apply(wc, arguments); };
      let shot, afterErr;
      try { shot=await p.screenshot(); } finally { wc.capturePage=orig; }
      const left1=await wc.executeJavaScript("!!document.getElementById('tai-marks-overlay')");
      wc.capturePage=async function(){ throw new Error('capture failed'); }; let msg='';
      try { await p.screenshot(); } catch(e){ msg=e.message; } finally { wc.capturePage=orig; }
      afterErr=await wc.executeJavaScript("!!document.getElementById('tai-marks-overlay')");
      return {seen, left1, afterErr, msg, same: before===await rect(), len: shot.length};`);
    assert.equal(r.seen.length, 1); assert.ok(r.seen[0], 'no badges were up while the picture was taken');
    assert.ok(r.seen[0].n >= 4, 'badges: ' + JSON.stringify(r.seen[0]));
    for (const n of ['1', '2', '3', '4']) assert.ok(r.seen[0].txt.split(',').includes(n), 'badge ' + n + ' missing: ' + r.seen[0].txt);
    assert.equal(r.seen[0].pe, 'none'); assert.equal(r.seen[0].hit, 'i1', 'the badges are in the way of the mouse');
    assert.equal(r.left1, false, 'badges left on the page after the picture');
    assert.equal(r.msg, 'capture failed'); assert.equal(r.afterErr, false, 'badges left on the page after an error');
    assert.equal(r.same, true, 'the badges moved the page'); assert.ok(r.len > 500, 'empty picture');
    return r.seen[0].n + ' badges, removed';
  });
  await step('icons: hover shows the tooltip text (role=tooltip and a plain floating box) and the next page read reports it', async () => {
    const r = await inApp(`${paneJs}
      const a=await p.hover(3); const s=await p.getState(); const b=await p.hover(4); const s2=await p.getState(); const c=await p.hover(1); const s3=await p.getState();
      return {a, tip:s.tooltip, b, tip2:s2.tooltip, c, tip3:s3.tooltip};`);
    assert.equal(r.a, 'Hovered. Tooltip: "Playback"'); assert.equal(r.tip, 'Playback');
    assert.equal(r.b, 'Hovered. Tooltip: "Detections"', JSON.stringify(r)); assert.equal(r.tip2, 'Detections');
    assert.equal(r.c, 'Hovered. No tooltip appeared.'); assert.equal(r.tip3, '');
    return 'ok';
  });
}

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-e2e-'));
  const args = ['.', `--inspect=${PORT}`, `--user-data-dir=${userData}`, ...(process.argv.includes('--no-sandbox') ? ['--no-sandbox'] : [])];
  child = spawn(electronExe, args, { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { TAI_E2E: '1', ELECTRON_ENABLE_LOGGING: '1' }) });
  child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  const killer = setTimeout(() => { console.log('TIMEOUT'); finish(1); }, 240000);
  function finish(code) { clearTimeout(killer); try { child.kill(); } catch (e) { /* gone */ } setTimeout(() => process.exit(code), 500); }
  try {
    await connect();
    await step('app starts and the (fake) chat page loads on the left with the real buttons', async () => {
      let v = ''; for (let t = 0; t < 60 && !v; t++) { await sleep(500); try { v = await inApp(`const l=E&&E.left; if(!l) return ''; try{return await l.webContents.executeJavaScript("typeof window.trivediDesktop==='object' && typeof window.trivediDesktop.previewHtml==='function' ? location.href : ''")}catch(e){return ''}`); } catch (e) { v = ''; /* the window is not up yet: ask again */ } }
      assert.ok(v, 'the chat page did not get window.trivediDesktop.previewHtml (preload / origin check)'); return v;
    });
    // ---- 1: Open preview ----
    await step('previewHtml() shows the page in the RIGHT pane; script runs, click changes text, localStorage works', async () => {
      const ok = await inApp(`return await E.left.webContents.executeJavaScript('window.trivediDesktop.previewHtml(' + JSON.stringify(${JSON.stringify(PAGE)}) + ',"My test page")')`);
      assert.equal(ok, true, 'previewHtml returned ' + ok);
      let url = ''; for (let t = 0; t < 40; t++) { url = await inApp(`return E.pane.webContents.getURL()`); if (/^taipage:\/\/[a-z0-9-]+\/$/.test(url) && !(await inApp(`return E.pane.webContents.isLoading()`))) break; await sleep(300); }
      assert.match(url, /^taipage:\/\/[a-z0-9-]+\/$/, 'pane URL is ' + url);
      const lay = await inApp(`const b=E.pane.getBounds(), l=E.left.getBounds(), w=electron.BaseWindow.getAllWindows()[0].getContentBounds(); return {pane:b, left:l, win:w.width}`);
      // the pane's own numbers are inside its frame (a 3 px glow edge); the frame starts where the chat ends
      assert.ok(lay.left.x === 0 && lay.pane.width > 200 && lay.left.width + lay.pane.width + 2 * lay.pane.x === lay.win, 'pane is not on the right of the chat: ' + JSON.stringify(lay));
      assert.equal(await inApp(`return await E.pane.webContents.executeJavaScript("document.getElementById('w').textContent")`), 'script ran', 'page script did not run');
      // a real mouse click on the button
      const r = await inApp(`return await E.pane.webContents.executeJavaScript("(()=>{const r=document.getElementById('b').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()")`);
      await inApp(`const wc=E.pane.webContents; wc.focus(); wc.sendInputEvent({type:'mouseMove',x:${r.x},y:${r.y}}); wc.sendInputEvent({type:'mouseDown',x:${r.x},y:${r.y},button:'left',clickCount:1}); wc.sendInputEvent({type:'mouseUp',x:${r.x},y:${r.y},button:'left',clickCount:1})`);
      await sleep(500);
      assert.equal(await inApp(`return await E.pane.webContents.executeJavaScript("document.getElementById('msg').textContent")`), 'clicked', 'click did not change the text');
      assert.equal(await inApp(`return await E.pane.webContents.executeJavaScript("localStorage.getItem('k')")`), 'v1', 'localStorage did not keep the value');
      assert.equal(await inApp(`return await E.pane.webContents.executeJavaScript("document.getElementById('ls').textContent")`), 'v1');
      let tb = ''; for (let k = 0; k < 20; k++) { tb = await inApp(`return await E.toolbar.webContents.executeJavaScript("(document.getElementById('pvn')||{}).textContent||''")`); if (tb) break; await sleep(300); }
      assert.equal(tb, 'Preview: My test page', 'toolbar shows "' + tb + '"');
      assert.equal(await inApp(`return await E.toolbar.webContents.executeJavaScript("getComputedStyle(document.getElementById('dl')).display!=='none' && document.getElementById('dl').offsetWidth>0")`), true, 'Download button not visible');
      const shot = await inApp(`const i=await E.pane.webContents.capturePage(); const s=i.getSize(); return {w:s.width,h:s.height,len:i.toPNG().length}`);
      assert.ok(shot.w > 200 && shot.len > 500, 'pane picture is empty: ' + JSON.stringify(shot));
      return url.replace(/^.*[\\/]/, '') + ', pane ' + lay.pane.width + 'x' + lay.pane.height;
    });
    // ---- 2: page check at computer and phone width ----
    let shots = null;
    await step('page check (capturePanePages) returns computer and phone pictures', async () => {
      shots = await inApp(`
        const wc=E.pane.webContents; const seen=[]; const orig=wc.executeJavaScript;
        wc.executeJavaScript=async function(c,g){const r=await orig.call(wc,c,g); if(/innerWidth/.test(c)) seen.push(r); return r};
        let out; try { out=await E.capturePanePages(); } finally { wc.executeJavaScript=orig; }   // the app's own page-check code, unchanged
        const ni=b=>electron.nativeImage.createFromBuffer(Buffer.from(b,'base64'));
        return {seen, shots: out.map(o=>{const img=ni(o.shot), s=img.getSize(), bm=img.toBitmap(); const px=(x,y)=>{const i=(y*s.width+x)*4; return [bm[i+2],bm[i+1],bm[i]]}; return {view:o.view, at:o.at, b64:o.shot, edge:px(s.width-3, s.height-3)}})};`);
      const d = shots.shots.find(s => s.view === 'desktop'), p = shots.shots.find(s => s.view === 'phone');
      console.log('      viewport widths the page saw during capture: ' + JSON.stringify(shots.seen));
      assert.ok(d, 'no computer-width picture was returned');
      d.size = jpegWidth(Buffer.from(d.b64, 'base64'));
      assert.ok(d.size.w > 300 && d.size.w <= 1280, 'computer picture width ' + d.size.w);
      assert.ok(shots.seen.some(s => s.w === 1280), 'the page never saw a 1280-wide window: ' + JSON.stringify(shots.seen));
      const msg = 'computer picture ' + d.size.w + 'x' + d.size.h + ', page saw ' + shots.seen.filter(s => s.w === 1280).length + 'x 1280';
      return msg;
    });
    await step('PHONE width: the page really sees a ~390 wide window and a ~390 wide picture comes back (real-Windows emulation check)', async () => {
      assert.ok(shots, 'no capture result');
      const p = shots.shots.find(s => s.view === 'phone');
      const sawPhone = shots.seen.some(s => s.w >= 300 && s.w <= 520);
      assert.ok(sawPhone, 'PHONE EMULATION DID NOT WORK on this machine: the page never saw a phone-sized window; widths seen: ' + JSON.stringify(shots.seen) + ' (the app then skips the phone picture)');
      assert.ok(p, 'PHONE EMULATION: the window was phone-sized but no phone picture was returned');
      const sz = jpegWidth(Buffer.from(p.b64, 'base64'));
      assert.ok(sz.w >= 330 && sz.w <= 420, 'phone picture is ' + sz.w + ' wide, expected about 390');
      const e = p.edge; // page background is pure red; a blank/white margin would mean the picture is not of a phone-width page
      assert.ok(e[0] > 200 && e[1] < 80 && e[2] < 80, 'phone picture corner is not the page background (rgb ' + e.join(',') + '): the picture may include blank space');
      return 'phone picture ' + sz.w + 'x' + sz.h;
    });
    // ---- 3: isolation ----
    await step('browser pane session is separate from the chat (left) session', async () => {
      const r = await inApp(`
        await E.left.webContents.executeJavaScript("document.cookie='e2e_left=1; path=/'");
        await E.pane.webContents.executeJavaScript("document.cookie='e2e_pane=1; path=/'; 0").catch(()=>0);
        const names=async s=>(await s.cookies.get({})).map(c=>c.name);
        return {left:await names(E.ses), pane:await names(E.paneSes), same:E.ses===E.paneSes, lp:E.ses.getStoragePath(), pp:E.paneSes.getStoragePath(), leftLS: await E.left.webContents.executeJavaScript("localStorage.setItem('e2e_leftkey','1'), localStorage.length"), paneHasLeftKey: await E.pane.webContents.executeJavaScript("localStorage.getItem('e2e_leftkey')")}`);
      assert.equal(r.same, false, 'same session object');
      assert.ok(r.left.includes('e2e_left'), 'the left cookie was not stored in the left session: ' + JSON.stringify(r));
      assert.ok(!r.pane.includes('e2e_left'), 'the left (chat) cookie leaked into the pane session');
      assert.ok(!r.left.includes('e2e_pane'), 'a pane cookie leaked into the chat session');
      assert.equal(r.paneHasLeftKey, null, 'chat localStorage visible in the pane');
      assert.notEqual(r.lp, r.pp, 'both sessions use the same storage folder');
      return 'left/pane use different storage';
    });
    // ---- 4: the pane cannot press the app buttons ----
    await step('the pane page does NOT get the app buttons (window.trivediDesktop)', async () => {
      assert.equal(await inApp(`return await E.pane.webContents.executeJavaScript("typeof window.trivediDesktop")`), 'undefined');
    });
    // ---- 5: tabs (0.6.0) ----
    const pv = (name, html) => inApp(`return await E.left.webContents.executeJavaScript('window.trivediDesktop.previewHtml(' + JSON.stringify(${JSON.stringify(html)}) + ',' + JSON.stringify(${JSON.stringify(name)}) + ')')`);
    const waitPane = async (re, ms) => { let u = ''; for (let t = 0; t < (ms || 60); t++) { u = await inApp(`return E.pane.webContents.getURL()`); if (re.test(u) && !(await inApp(`return E.pane.webContents.isLoading()`))) return u; await sleep(300); } throw new Error('pane URL is ' + u + ', expected ' + re); };
    const tabList = () => inApp(`return {active:E.tabs.activeId, list:E.tabs.list.map(t=>({id:t.id,kind:t.kind,title:t.title,url:t.url}))}`);
    const paneText = id => inApp(`return await E.pane.webContents.executeJavaScript("(document.getElementById('${id}')||{}).textContent||''")`);
    const toolbarCmd = (name, arg) => inApp(`return await E.toolbar.webContents.executeJavaScript(${JSON.stringify("tb.cmd(" + JSON.stringify(name) + "," + JSON.stringify(arg || '') + ")")})`);
    const pageA = '<!doctype html><title>x</title><body style="margin:0;background:#222;color:#fff"><h1 id=who>page A</h1><p id=ls></p><script>document.getElementById("ls").textContent=localStorage.getItem("k")||"none"</script>';
    const pageB = '<!doctype html><title>x</title><body style="margin:0;background:#222;color:#fff"><h1 id=who>page B</h1>';
    let before;
    await step('tabs: the first page is in its own tab (named after the page); a different page opens a second tab', async () => {
      before = await tabList();
      const mine = before.list.filter(t => t.kind === 'preview'); assert.equal(mine.length, 1, 'expected 1 page tab: ' + JSON.stringify(before));
      assert.equal(mine[0].title, 'My test page'); assert.equal(before.active, mine[0].id);
      assert.equal(await pv('Page A', pageA), true); await waitPane(/^taipage:\/\//);
      const a = await tabList(); assert.equal(a.list.length, before.list.length + 1, 'a new page did not get a new tab'); assert.equal(await paneText('who'), 'page A');
      assert.equal(a.list.find(t => t.id === a.active).title, 'Page A');
      return a.list.length + ' tabs';
    });
    await step('tabs: two pages -> two tabs; sending the same page name again re-uses its tab (and keeps its saved data)', async () => {
      assert.equal(await pv('Page B', pageB), true); await waitPane(/^taipage:\/\//); await sleep(300);
      const b = await tabList(); assert.equal(await paneText('who'), 'page B');
      assert.equal(await pv('Page A', pageA.replace('page A', 'page A v2')), true); await sleep(800); await waitPane(/^taipage:\/\//);
      const c = await tabList(); assert.equal(c.list.length, b.list.length, 'same name opened another tab'); assert.equal(c.list.find(t => t.id === c.active).title, 'Page A');
      assert.equal(await paneText('who'), 'page A v2', 'the tab did not reload with the new page');
      return c.list.length + ' tabs';
    });
    await step('tabs: switching shows the right page (only the shown tab is visible, all fill the pane)', async () => {
      const t = await tabList(), mine = n => t.list.find(x => x.title === n);
      await toolbarCmd('tab-switch', mine('Page B').id); await sleep(500);
      assert.equal((await tabList()).active, mine('Page B').id); assert.equal(await paneText('who'), 'page B');
      await toolbarCmd('tab-switch', mine('My test page').id); await sleep(500);
      assert.equal(await paneText('msg'), 'clicked', 'switching back did not show the first page as it was left');
      const lay = await inApp(`const w=electron.BaseWindow.getAllWindows()[0].getContentBounds(), out=[]; for(const [id,v] of E.views){ const b=v.getBounds(); let vis=null; try{vis=v.getVisible()}catch(e){} out.push({id,b,vis}); } const iw=await E.pane.webContents.executeJavaScript('({w:innerWidth,h:innerHeight,z:require?0:0})').catch(()=>null); return {w:w.width,h:w.height,out,active:E.tabs.activeId,iw}`);
      const bounds = lay.out.map(o => JSON.stringify(o.b)); assert.equal(new Set(bounds).size, 1, 'tab views have different sizes: ' + bounds.join(' '));
      const shown = lay.out.filter(o => o.vis === true); if (lay.out.every(o => o.vis !== null)) { assert.equal(shown.length, 1, 'visible views: ' + shown.length); assert.equal(shown[0].id, lay.active); }
      const b = lay.out[0].b; assert.ok(b.width > 300 && b.height > 300, 'pane too small ' + JSON.stringify(b));
      const inner = await inApp(`return await E.pane.webContents.executeJavaScript("({w:window.innerWidth,h:window.innerHeight,dpr:window.devicePixelRatio})")`);
      assert.ok(Math.abs(inner.w - b.width) <= 1 && Math.abs(inner.h - b.height) <= 1, 'the page does not fill the pane: page ' + JSON.stringify(inner) + ' pane ' + JSON.stringify(b));
      assert.equal(await inApp(`return E.pane.webContents.getZoomFactor()`), 1);
      return 'pane ' + b.width + 'x' + b.height + ', page ' + inner.w + 'x' + inner.h;
    });
    await step('tabs: a link with target=_blank and window.open() each open a new tab (not blocked)', async () => {
      const linkPage = '<!doctype html><title>x</title><body style="margin:0"><a id=l target=_blank href="https://e2e.example/blank" style="display:block;font-size:30px;padding:20px">open</a><button id=w style="font-size:30px;padding:20px" onclick="window.open(\'https://e2e.example/script\')">script</button><h1 id=who>link page</h1>';
      assert.equal(await pv('Link page', linkPage), true); await waitPane(/^taipage:\/\//); await sleep(300);
      const clickOn = async id => { const r = await inApp(`return await E.pane.webContents.executeJavaScript("(()=>{const r=document.getElementById('${id}').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()")`);
        await inApp(`const wc=E.pane.webContents; wc.focus(); wc.sendInputEvent({type:'mouseMove',x:${r.x},y:${r.y}}); wc.sendInputEvent({type:'mouseDown',x:${r.x},y:${r.y},button:'left',clickCount:1}); wc.sendInputEvent({type:'mouseUp',x:${r.x},y:${r.y},button:'left',clickCount:1})`); };
      const n0 = (await tabList()).list.length;
      await clickOn('l'); await waitPane(/^https:\/\/e2e\.example\/blank/);
      let t = await tabList(); assert.equal(t.list.length, n0 + 1, 'target=_blank did not open a tab'); assert.equal(await paneText('site'), 'site /blank');
      const linkTab = t.list.find(x => x.title === 'Link page'); await toolbarCmd('tab-switch', linkTab.id); await sleep(500);
      await clickOn('w'); await waitPane(/^https:\/\/e2e\.example\/script/);
      t = await tabList(); assert.equal(t.list.length, n0 + 2, 'window.open did not open a tab'); assert.equal(await paneText('site'), 'site /script');
      return t.list.length + ' tabs';
    });
    await step('tabs: closing works (x on a tab), the one on the right is shown, and closing the last one leaves a fresh tab', async () => {
      let t = await tabList(), n = t.list.length;
      await toolbarCmd('tab-close', t.active);
      let u = await tabList(); for (let k = 0; k < 40 && u.list.length !== n - 1; k++) { await sleep(250); u = await tabList(); }
      assert.equal(u.list.length, n - 1); assert.ok(!u.list.some(x => x.id === t.active) && u.list.some(x => x.id === u.active), 'no tab shown after closing');
      // the page view of a closed tab goes a moment after the tab does: wait for the real state (views = tabs) instead of a fixed pause
      let vs = -1; for (let k = 0; k < 40; k++) { vs = await inApp(`return E.views.size`); if (vs === n - 1) break; await sleep(250); }
      assert.equal(vs, n - 1, 'the closed tab still has a page view');
      assert.equal(await inApp(`return E.tabs.list.length`), n - 1);
      for (let k = 0; k < 20; k++) { const w = await tabList(); if (w.list.length === 1) { await toolbarCmd('tab-close', w.active); await sleep(500); break; } await toolbarCmd('tab-close', w.active); await sleep(200); }
      let z = await tabList(); for (let k = 0; k < 40 && !(z.list.length === 1 && z.list[0].url); k++) { await sleep(250); z = await tabList(); }
      assert.equal(z.list.length, 1, 'expected one fresh tab, got ' + z.list.length); assert.ok(z.list[0].url);
      return 'ok';
    });
    await step('tabs: the keyboard works (Ctrl+T new tab, Ctrl+Tab switch, Ctrl+W close)', async () => {
      const key = (k, mods) => inApp(`const wc=E.pane.webContents; wc.focus(); wc.sendInputEvent({type:'keyDown',keyCode:${JSON.stringify(k)},modifiers:${JSON.stringify(mods)}}); wc.sendInputEvent({type:'keyUp',keyCode:${JSON.stringify(k)},modifiers:${JSON.stringify(mods)}})`);
      const n0 = (await tabList()).list.length;
      const mod = process.platform === 'darwin' ? 'meta' : 'control';   // Cmd on a Mac
      await key('T', [mod]); await sleep(600); let t = await tabList(); assert.equal(t.list.length, n0 + 1, 'Ctrl+T did not open a tab');
      const second = t.active; await key('Tab', ['control']); await sleep(400); t = await tabList(); assert.notEqual(t.active, second, 'Ctrl+Tab did not switch');
      await key('Tab', ['control', 'shift']); await sleep(400); t = await tabList(); assert.equal(t.active, second, 'Ctrl+Shift+Tab did not go back');
      await key('W', [mod]); await sleep(500); t = await tabList(); assert.equal(t.list.length, n0, 'Ctrl+W did not close the tab');
      return 'ok';
    });
    // ---- 5b: Code mode previews open in their OWN tab (0.6.5) ----
    await step('Code preview: opens in a NEW tab, the person\'s own page tab is not replaced, and the same preview again re-uses that tab', async () => {
      const dirs = await inApp(`return {docs: electron.app.getPath('documents'), ud: electron.app.getPath('userData')}`);
      const proj = path.join(dirs.docs, 'TrivediAI Projects', 'e2e-codetab-' + process.pid);
      fs.mkdirSync(proj, { recursive: true });
      const html = v => '<!doctype html><meta charset=utf-8><title>code</title><body><h1 id=who>' + v + '</h1></body>';
      try {
        fs.writeFileSync(path.join(proj, 'index.html'), html('code v1'));
        fs.writeFileSync(path.join(dirs.ud, 'projects.json'), JSON.stringify({ e2echat: proj }));
        const codePreview = () => inApp(`return await E.left.webContents.executeJavaScript("window.trivediDesktop.code.preview('e2echat')")`);
        // the person's own page, in its own tab
        await toolbarCmd('tab-new'); await sleep(300);
        await toolbarCmd('go', 'https://e2e.example/mine'); await waitPane(/^https:\/\/e2e\.example\/mine/);
        const mine = (await tabList()).active, n0 = (await tabList()).list.length;
        assert.equal(await paneText('site'), 'site /mine');
        // 1st preview
        assert.equal(await codePreview(), true, 'the app said there was nothing to preview');
        let t = await tabList(); for (let k = 0; k < 40 && t.list.length !== n0 + 1; k++) { await sleep(250); t = await tabList(); }
        assert.equal(t.list.length, n0 + 1, 'the preview did not open a second tab (tabs: ' + JSON.stringify(t.list.map(x => x.kind + ':' + x.url)) + ')');
        const pvTab = t.list.find(x => x.id === t.active); assert.notEqual(pvTab.id, mine, 'the preview replaced the person\'s tab instead of opening a new one');
        assert.equal(pvTab.kind, 'preview'); assert.match(pvTab.url, /^file:/);
        await waitPane(/^file:/); assert.equal(await paneText('who'), 'code v1');
        const still = await inApp(`const v=E.views.get(${JSON.stringify(mine)}); return v ? {url:v.webContents.getURL(), site: await v.webContents.executeJavaScript("(document.getElementById('site')||{}).textContent||''")} : null`);
        assert.ok(still, 'the first tab lost its page view'); assert.equal(still.url, 'https://e2e.example/mine'); assert.equal(still.site, 'site /mine', 'the first tab no longer shows its page');
        // the same preview again: the file changed, still 2 tabs, the preview tab reloads
        fs.writeFileSync(path.join(proj, 'index.html'), html('code v2'));
        assert.equal(await codePreview(), true);
        let v2 = ''; for (let k = 0; k < 40; k++) { await sleep(250); const a = await tabList(); if (a.active === pvTab.id) { v2 = await paneText('who'); if (v2 === 'code v2') break; } }
        assert.equal(v2, 'code v2', 'the preview tab did not reload');
        t = await tabList(); assert.equal(t.list.length, n0 + 1, 'the same preview piled up another tab'); assert.equal(t.active, pvTab.id);
        assert.ok(t.list.some(x => x.id === mine && x.url === 'https://e2e.example/mine'));
        return t.list.length + ' tabs';
      } finally { try { fs.rmSync(proj, { recursive: true, force: true }); } catch (e) { /* leave it */ } }
    });
    // ---- 6: Browser mode, the whole task (Dec 19 2026). The real app, the real left page and buttons, the real pane and agent; only the TrivediAI server is pretend
    //         (a scripted brain, see test/e2e-hook.js) and the website is a small fake one. Nothing signs in anywhere. ----
    const leftJs = js => inApp(`return await E.left.webContents.executeJavaScript(${JSON.stringify(js)})`);
    const paneEval = js => inApp(`return await E.pane.webContents.executeJavaScript(${JSON.stringify(js)})`);
    const waitEvents = async (type, ms) => { let ev = []; for (let t = 0; t < (ms || 120); t++) { ev = await leftJs('window.__ev'); if (ev.some(e => e.type === type)) return ev; await sleep(250); } throw new Error('no "' + type + '" event reached the chat page; events: ' + JSON.stringify(ev)); };
    const brainReset = () => inApp(`E.brain.calls.length=0; E.brain.queue.length=0; 1`);
    let formTab = null;
    await step('Browser mode: a task types in box 1, clicks Go 2 and finishes (real typing and clicking in the shown tab; events reach the chat page)', async () => {
      assert.equal(await leftJs("window.trivediDesktop.openUrl('https://e2e.example/form')"), null);
      await waitPane(/^https:\/\/e2e\.example\/form$/);
      formTab = (await tabList()).active;
      assert.equal(await paneText('site'), 'form /form');
      await leftJs("window.__ev=[]; window.trivediDesktop.onEvent(function(e){ window.__ev.push(e); }); 1");
      await brainReset();
      await inApp(`const B=E.brain; B.queue.push(
        b=>({do:'type', ref:E.refOf(b,/Box 1/), text:'hello 123', say:'Type hello 123 in box 1'}),
        b=>({do:'click', ref:E.refOf(b,/Go 2/), say:'Press Go 2'}),
        {do:'done', answer:'I typed hello 123 and pressed Go 2.'}); 1`);
      const taskId = await leftJs("window.trivediDesktop.start('Type hello 123 into box 1 and press Go 2')");
      assert.ok(/^[0-9a-f-]{36}$/.test(taskId), 'start() gave ' + taskId);
      const ev = await waitEvents('done');
      assert.equal(ev.filter(e => e.type === 'step').length, 2, 'steps: ' + JSON.stringify(ev.map(e => e.type)));
      assert.ok(ev.every(e => e.taskId === taskId), 'events carry the task id');
      assert.equal(ev.find(e => e.type === 'done').answer, 'I typed hello 123 and pressed Go 2.');
      assert.ok(!ev.some(e => e.type === 'error' || e.type === 'ask' || e.type === 'confirm'), 'unexpected events: ' + JSON.stringify(ev));
      assert.equal(await paneEval("document.getElementById('box1').value"), 'hello 123', 'the text was not typed into box 1 of the shown tab');
      assert.equal(await paneEval("document.getElementById('out').textContent"), 'clicked 2:hello 123', 'Go 2 was not clicked (or was clicked before the typing)');
      const calls = await inApp(`return E.brain.calls`);
      assert.equal(calls.length, 3, 'the brain was asked ' + calls.length + ' times');
      assert.equal(calls[0].task, 'Type hello 123 into box 1 and press Go 2');
      assert.equal(calls[0].url, 'https://e2e.example/form', 'the page the helper saw is not the shown tab: ' + calls[0].url);
      assert.ok(calls[0].elements.some(e => /Box 1/.test(e)) && calls[0].elements.some(e => /Go 2/.test(e)), 'the numbered items are missing: ' + JSON.stringify(calls[0].elements));
      assert.ok(/form \/form/.test(calls[0].text), 'page text missing');
      assert.ok(calls[0].shotLen > 1000 && calls[0].shotHead.startsWith('/9j/'), 'no JPEG picture of the page went with the question (' + calls[0].shotLen + ')');
      assert.ok(calls[2].history.length === 2 && calls[2].history[0].do === 'type' && calls[2].history[1].do === 'click', 'history: ' + JSON.stringify(calls[2].history));
      assert.ok(/Typed/.test(calls[1].history[0].result) && /Clicked/.test(calls[2].history[1].result), 'results: ' + JSON.stringify(calls[2].history));
      const tb = await inApp(`return await E.toolbar.webContents.executeJavaScript("document.body.className+'|'+(document.getElementById('stop')||{}).hidden")`).catch(() => '');
      return calls.length + ' steps, shot ' + calls[0].shotLen + ' chars' + (tb ? ', toolbar ' + tb : '');
    });
    await step('Browser mode: the app never types into a password box (it asks the person), asks before Save, and "No" leaves the page alone', async () => {
      await paneEval("document.getElementById('out').textContent='nothing yet'; 1");
      await leftJs('window.__ev=[]; 1'); await brainReset();
      await inApp(`E.brain.queue.push(
        b=>({do:'type', ref:E.refOf(b,/Password/), text:'hunter2', say:'Type the password'}),
        b=>({do:'click', ref:E.refOf(b,/Save/), say:'Press Save'}),
        {do:'done', answer:'Stopped before saving.'}); 1`);
      const taskId = await leftJs("window.trivediDesktop.start('Fill in the password and save')");
      let ev = await waitEvents('ask');
      assert.ok(ev.find(e => e.type === 'ask').sensitive === true, 'the password question was not marked private');
      assert.equal(await paneEval("document.getElementById('pw').value"), '', 'the AI typed into the password box');
      await leftJs(`window.trivediDesktop.reply({ taskId: ${JSON.stringify(taskId)}, text: '' })`);
      ev = await waitEvents('confirm');
      assert.equal(ev.find(e => e.type === 'confirm').label, 'Save');
      assert.equal(await paneEval("document.getElementById('out').textContent"), 'nothing yet', 'Save was pressed before the person said Yes');
      await leftJs(`window.trivediDesktop.reply({ taskId: ${JSON.stringify(taskId)}, yes: false })`);
      ev = await waitEvents('done');
      assert.equal(await paneEval("document.getElementById('out').textContent"), 'nothing yet', 'Save was pressed after No');
      assert.equal(await paneEval("document.getElementById('pw').value"), '');
      return 'ask, confirm, done';
    });
    await step('Browser mode: with two tabs open the task works the tab that is SHOWN (and leaves the other one alone); Stop ends a task', async () => {
      assert.equal(await leftJs("window.trivediDesktop.openUrl('https://e2e.example/form2')"), null);
      await waitPane(/^https:\/\/e2e\.example\/form2$/);
      const second = (await tabList()).active; assert.notEqual(second, formTab);
      await leftJs('window.__ev=[]; 1'); await brainReset();
      await inApp(`E.brain.queue.push(b=>({do:'type', ref:E.refOf(b,/Box 1/), text:'second tab', say:'Type'}), {do:'done', answer:'ok'}); 1`);
      await leftJs("window.trivediDesktop.start('Type in box 1')"); await waitEvents('done');
      assert.equal(await paneEval("document.getElementById('box1').value"), 'second tab', 'the shown tab did not get the text');
      const calls = await inApp(`return E.brain.calls`); assert.equal(calls[0].url, 'https://e2e.example/form2');
      await toolbarCmd('tab-switch', formTab); await sleep(500);
      assert.equal(await paneEval("document.getElementById('box1').value"), 'hello 123', 'the other tab was changed');
      // a task that switches tab while it works follows the tab that is shown at each step
      await leftJs('window.__ev=[]; 1'); await brainReset();
      await inApp(`E.brain.queue.push(b=>{ E.tabs.activate('${second}'); return {do:'wait', say:'Wait'}; }, b=>({do:'type', ref:E.refOf(b,/Box 1/), text:'followed', say:'Type'}), {do:'done', answer:'ok'}); 1`);
      await leftJs("window.trivediDesktop.start('Follow the shown tab')"); await waitEvents('done');
      const calls2 = await inApp(`return E.brain.calls`); assert.equal(calls2[1].url, 'https://e2e.example/form2', 'the second step still looked at the old tab');
      // Stop
      await leftJs('window.__ev=[]; 1'); await brainReset();
      await inApp(`E.brain.queue.push({do:'ask_user', answer:'Waiting for you'}); 1`);
      const id = await leftJs("window.trivediDesktop.start('Wait for me')"); await waitEvents('ask');
      await leftJs('window.trivediDesktop.stop()'); await waitEvents('stopped');
      const ok = await leftJs("window.trivediDesktop.start('Another task right after')");   // a new task can start after Stop
      assert.ok(ok && ok !== id); await sleep(1500); await leftJs('window.trivediDesktop.stop()');
      return 'ok';
    });
    await step('Browser mode: when the AI presses Escape on the page (to close a pop-up), that does not stop its own task', async () => {
      await leftJs('window.__ev=[]; 1'); await brainReset();
      await inApp(`E.brain.queue.push({do:'key', key:'Escape', say:'Close the pop-up'}, {do:'done', answer:'Closed it.'}); 1`);
      await leftJs("window.trivediDesktop.start('Close the pop-up')");
      const ev = await waitEvents('done', 80);
      assert.ok(!ev.some(e => e.type === 'stopped'), 'the AI pressing Escape stopped its own task: ' + JSON.stringify(ev.map(e => e.type)));
      return 'ok';
    });
    await step('Browser mode: the PERSON pressing Esc in the browser still stops the task', async () => {
      await leftJs('window.__ev=[]; 1'); await brainReset();
      await inApp(`E.brain.queue.push({do:'ask_user', answer:'Waiting for you'}); 1`);
      await leftJs("window.trivediDesktop.start('Wait for the person')"); await waitEvents('ask');
      await inApp(`const wc=E.pane.webContents; wc.focus(); wc.sendInputEvent({type:'keyDown',keyCode:'Escape'}); wc.sendInputEvent({type:'keyUp',keyCode:'Escape'}); 1`);
      await waitEvents('stopped', 40); return 'ok';
    });
    // ---- 7: Computer mode can see the screen (Dec 19 2026). Only the picture part is run here: it is what Computer mode looks at on every step; the mouse and keyboard stay untouched. ----
    await step('Computer mode: the screen picture (the same capture the Computer button uses) is a real JPEG with the screen size', async () => {
      const c = await inApp(`return await E.captureScreen()`);
      assert.ok(c && typeof c.shot === 'string' && c.shot.length > 1000, 'the screen picture is empty');
      const buf = Buffer.from(c.shot, 'base64'), sz = jpegWidth(buf);
      assert.ok(sz.w >= 300 && sz.w <= 1280 && sz.h >= 200, 'picture ' + sz.w + 'x' + sz.h);
      assert.ok(c.width >= 640 && c.height >= 480 && Number.isInteger(c.width) && Number.isInteger(c.height), 'screen size ' + c.width + 'x' + c.height);
      assert.ok(Math.abs(sz.w / sz.h - c.width / c.height) < 0.05, 'the picture is not the shape of the screen: ' + sz.w + 'x' + sz.h + ' vs ' + c.width + 'x' + c.height);
      return 'screen ' + c.width + 'x' + c.height + ', picture ' + sz.w + 'x' + sz.h + ', ' + Math.round(buf.length / 1024) + ' KB';
    });
    await iconE2E({ step, inApp, pv, waitPane, sleep });
  } catch (e) { results.push({ name: 'test setup', ok: false, detail: e.message }); console.log('FAIL  test setup\n      ' + e.message); }
  const bad = results.filter(r => !r.ok);
  console.log('\n' + (results.length - bad.length) + ' passed, ' + bad.length + ' failed');
  if (bad.length) console.log('\n---- app log (last 2000 chars) ----\n' + log.slice(-2000));
  finish(bad.length ? 1 : 0);
})();
