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

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'tai-e2e-'));
  const args = ['.', `--inspect=${PORT}`, `--user-data-dir=${userData}`, ...(process.argv.includes('--no-sandbox') ? ['--no-sandbox'] : [])];
  child = spawn(electronExe, args, { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { TAI_E2E: '1', ELECTRON_ENABLE_LOGGING: '1' }) });
  child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
  const killer = setTimeout(() => { console.log('TIMEOUT'); finish(1); }, 150000);
  function finish(code) { clearTimeout(killer); try { child.kill(); } catch (e) { /* gone */ } setTimeout(() => process.exit(code), 500); }
  try {
    await connect();
    await step('app starts and the (fake) chat page loads on the left with the real buttons', async () => {
      let v = ''; for (let t = 0; t < 60 && !v; t++) { await sleep(500); v = await inApp(`const l=E&&E.left; if(!l) return ''; try{return await l.webContents.executeJavaScript("typeof window.trivediDesktop==='object' && typeof window.trivediDesktop.previewHtml==='function' ? location.href : ''")}catch(e){return ''}`); }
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
  } catch (e) { results.push({ name: 'test setup', ok: false, detail: e.message }); console.log('FAIL  test setup\n      ' + e.message); }
  const bad = results.filter(r => !r.ok);
  console.log('\n' + (results.length - bad.length) + ' passed, ' + bad.length + ' failed');
  if (bad.length) console.log('\n---- app log (last 2000 chars) ----\n' + log.slice(-2000));
  finish(bad.length ? 1 : 0);
})();
