// Real-Electron check of the page reader and the click/type/key/scroll code on a local page.
// Run: xvfb-run -a npx electron --no-sandbox test/smoke-electron.cjs   (on Windows: npx electron test/smoke-electron.cjs)
const { app, BrowserWindow } = require('electron');
const { Pane } = require('../lib/pane');
const assert = require('node:assert/strict');
const HTML = `<body style="margin:0"><h1>Test</h1><button id=b onclick="document.title='clicked'">Save</button>
<input id=t name=user><input type=password name=pw value=secret><div style="height:3000px"></div><button style="display:none">x</button></body>`;
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 800, height: 600, show: false });
  await w.loadURL('data:text/html,' + encodeURIComponent(HTML));
  const p = new Pane(w.webContents);
  const s = await p.getState();
  console.log(s.elements);
  assert.equal(s.elements.length, 3); assert.ok(!JSON.stringify([s.text, s.elements, s.meta]).includes('secret'));
  await p.click(1); await p.settle(); assert.equal(await w.webContents.executeJavaScript('document.title'), 'clicked');
  await p.type(2, 'hello world'); assert.equal(await w.webContents.executeJavaScript('document.getElementById("t").value'), 'hello world');
  await p.type(2, 'again'); assert.equal(await w.webContents.executeJavaScript('document.getElementById("t").value'), 'again');
  console.log(await p.scroll('down')); assert.ok(await w.webContents.executeJavaScript('scrollY') > 100);
  console.log(await p.key('Tab'));
  // a button and a box inside a shadow root (Home Assistant pages are built this way)
  await w.webContents.executeJavaScript('window.scrollTo(0,0);var h=document.createElement("my-card");document.body.prepend(h);var r=h.attachShadow({mode:"open"});r.innerHTML=\'<button onclick="document.title=\\\'shadow\\\'">Turn off pool lights</button><input id=n>\';1');
  const s2 = await p.getState(); const sb = s2.elements.find(e => /Turn off pool lights/.test(e)); assert.ok(sb, s2.elements.join('|'));
  await p.click(Number(sb.match(/\[(\d+)\]/)[1])); await p.settle(); assert.equal(await w.webContents.executeJavaScript('document.title'), 'shadow');
  const si = s2.elements.find(e => /^\[\d+\] input type=text$/.test(e)); await p.type(Number(si.match(/\[(\d+)\]/)[1]), 'Pool');
  assert.equal(await w.webContents.executeJavaScript('document.querySelector("my-card").shadowRoot.getElementById("n").value'), 'Pool');
  const shot = await p.screenshot(); assert.ok(shot.length > 100); console.log('shot bytes', shot.length);
  console.log('SMOKE OK'); app.exit(0);
}).catch(e => { console.error('SMOKE FAIL', e); app.exit(1); });
