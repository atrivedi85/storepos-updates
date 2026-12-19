'use strict';
// What the person sees while Computer mode runs: the TrivediAI window steps aside (so the AI sees the real desktop), a small dark bar
// "TrivediAI is using your computer - Stop" sits at the top centre, and a thin orange border runs round the screen edges.
// Both overlay windows are click-through (border) or only the Stop button works (bar), and are hidden from screenshots (content protection).
const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function makeOverlay({ BrowserWindow, screen, globalShortcut, getWin, onStop }) {
  let bar = null, border = null, hidden = false, shortcut = false;
  const alive = w => w && !w.isDestroyed();
  const make = (opts, file, preload) => {
    const w = new BrowserWindow(Object.assign({ frame: false, transparent: true, resizable: false, movable: false, skipTaskbar: true, hasShadow: false, show: false, focusable: false, alwaysOnTop: true, fullscreenable: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: preload ? path.join(__dirname, '..', 'ui', preload) : undefined } }, opts));
    w.setAlwaysOnTop(true, 'screen-saver'); w.setContentProtection(true); w.setMenuBarVisibility(false);
    w.loadFile(path.join(__dirname, '..', 'ui', file));
    return w;
  };
  return {
    barContents: () => (alive(bar) ? bar.webContents : null),
    async begin() {
      const b = screen.getPrimaryDisplay().bounds;
      border = make({ x: b.x, y: b.y, width: b.width, height: b.height }, 'border.html');
      border.setIgnoreMouseEvents(true); border.once('ready-to-show', () => alive(border) && border.showInactive());
      const bw = 560, bh = 44;
      bar = make({ x: Math.round(b.x + (b.width - bw) / 2), y: b.y, width: bw, height: bh }, 'bar.html', 'bar-preload.js');
      bar.once('ready-to-show', () => alive(bar) && bar.showInactive());
      shortcut = globalShortcut.register('CommandOrControl+Shift+F12', onStop);
      await this.hideApp();
    },
    async hideApp() { const w = getWin(); if (alive(w) && !w.isMinimized()) { w.minimize(); hidden = true; } await sleep(600); },
    async showApp() { const w = getWin(); if (alive(w)) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); } hidden = false; await sleep(200); },
    async end() {
      for (const w of [bar, border]) { try { if (alive(w)) w.destroy(); } catch (e) { /* gone */ } }
      bar = border = null;
      if (shortcut) { try { globalShortcut.unregister('CommandOrControl+Shift+F12'); } catch (e) { /* ok */ } shortcut = false; }
      await this.showApp();
    },
    get hidden() { return hidden; },
  };
}
module.exports = { makeOverlay };
