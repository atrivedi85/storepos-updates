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
  const shot = await p.screenshot(); assert.ok(shot.length > 100); console.log('shot bytes', shot.length);
  console.log('SMOKE OK'); app.exit(0);
}).catch(e => { console.error('SMOKE FAIL', e); app.exit(1); });
