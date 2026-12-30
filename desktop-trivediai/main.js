'use strict';
const { clipboard, app, BaseWindow, BrowserWindow, WebContentsView, View, session, protocol, ipcMain, shell, dialog, Menu, nativeTheme, globalShortcut, desktopCapturer, screen, systemPreferences } = require('electron');
const googleSignIn = require('./lib/googlesignin');
nativeTheme.themeSource = 'dark';   // owner (Dec 18 2026): everything dark: window, menus, dialogs, scroll bars, and sites that follow the system
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { Agent } = require('./lib/agent');
const { Pane } = require('./lib/pane');
const { Tabs, restore, codeKey, START_URL, MAX_TABS } = require('./lib/tabs');
const { makeNet } = require('./lib/net');
const { Builder } = require('./lib/builder');
const preview = require('./lib/preview');
const { captureSite } = require('./lib/sitecheck');
const { Computer } = require('./lib/computer');
const { Files, rootProblem } = require('./lib/files');
const { WinInput } = require('./lib/wininput');
const { MacInput } = require('./lib/macinput');
const isMac = process.platform === 'darwin';
const { makeOverlay } = require('./lib/overlay');
const { capture } = require('./lib/screen');
const { safeProjectName, inside } = require('./lib/safety');
const { pathToFileURL } = require('url');
const { buildItems } = require('./lib/contextmenu');

// pages the chat writes get their own address (taipage://<name>/) so each keeps its own saved data; must be registered before the app is ready
protocol.registerSchemesAsPrivileged([{ scheme: preview.SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false } }]);
const pages = preview.makePages(20);

const HOME = 'https://trivedipos.com/ai/';
const UPDATE_URL = 'https://github.com/atrivedi85/storepos-updates/releases/download/trivediai-desktop-latest/';
const TABS_H = 36, BAR_H = 44, TOOLBAR_H = TABS_H + BAR_H, GLOW = 3, SPLIT = 0.42;   // the toolbar view holds two rows: the tabs, then the address bar
const IDLE = '#1f1e1d', ORANGE = '#ff7a1a';

let projectRoot = null;   // the folder of the Code task that is running or ran last: the browser pane may open files only from here
const approvedCmds = new Map();   // project folder -> commands the person said "don't ask again" for (until the app closes)
let win, left, frame, toolbar, ses, paneSes, agent = null, browserVisible = true, quitting = false;
// ---------- tabs (0.6.0): every tab is its own page view in the same browser session (paneSes); only the shown one is visible ----------
const tabs = new Tabs({ max: MAX_TABS });
const views = new Map();   // tab id -> WebContentsView (made when the tab is first shown)
let capturing = false, saveTimer = null;
const tabsFile = () => path.join(app.getPath('userData'), 'tabs.json');

// ---------- one copy only; remember the window ----------
if (!app.requestSingleInstanceLock()) { app.quit(); }
else app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

const stateFile = () => path.join(app.getPath('userData'), 'window.json');
function loadState() { try { const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); return s && s.width ? s : {}; } catch (e) { return {}; } }
function saveState() { try { if (!win || win.isDestroyed()) return; const b = win.getNormalBounds(); fs.writeFileSync(stateFile(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, max: win.isMaximized() })); } catch (e) { /* not important */ } }

const isTrivedi = u => { try { const x = new URL(u); return x.protocol === 'https:' && (x.hostname === 'trivedipos.com' || x.hostname.endsWith('.trivedipos.com')); } catch (e) { return false; } };
const fromLeft = e => left && e.sender === left.webContents && isTrivedi(e.senderFrame ? e.senderFrame.url : left.webContents.getURL());

// ---------- layout ----------
function layout() {
  if (!win || win.isDestroyed()) return;
  const b = win.getContentBounds(), w = b.width, h = b.height;
  const lw = browserVisible ? Math.round(w * SPLIT) : w;
  left.setBounds({ x: 0, y: 0, width: lw, height: h });
  toolbar.setVisible(browserVisible); frame.setVisible(browserVisible);
  if (browserVisible) {
    const rw = w - lw;
    toolbar.setBounds({ x: lw, y: 0, width: rw, height: TOOLBAR_H });
    frame.setBounds({ x: lw, y: TOOLBAR_H, width: rw, height: h - TOOLBAR_H });
    const pb = { x: GLOW, y: GLOW, width: Math.max(0, rw - 2 * GLOW), height: Math.max(0, h - TOOLBAR_H - 2 * GLOW) };
    for (const [id, v] of views) {   // every tab follows the pane size, the shown one is the only visible one; page zoom stays 100%
      v.setBounds(pb); v.setVisible(id === tabs.activeId);
      if (!capturing) { try { v.webContents.disableDeviceEmulation(); } catch (e) { /* none on */ } }   // a leftover "pretend screen" from the page check would make a page sit small in a corner
    }
  }
}
function showBrowser() { browserVisible = true; layout(); pushState(); }
function hideBrowser() { if (agent) return; browserVisible = false; layout(); }   // the AI needs to see the pane while it works
function glow(on) { frame.setBackgroundColor(on ? ORANGE : IDLE); }
function pushState() {
  if (!toolbar || toolbar.webContents.isDestroyed()) return;
  const at = activeTab(); if (!at) return;
  const wc = at.webContents, nh = wc.navigationHistory, pv = activePreview();
  toolbar.webContents.send('tb:state', { url: wc.getURL(), canBack: nh.canGoBack(), canForward: nh.canGoForward(), loading: wc.isLoading(), running: !!agent, preview: pv && preview.isPageUrl(wc.getURL(), pv.name) ? pv.name : '',
    tabs: tabs.list.map(t => { const v = views.get(t.id); return { id: t.id, title: t.title || hostOf(t.url) || 'New tab', favicon: t.favicon || '', active: t.id === tabs.activeId, loading: !!(v && !v.webContents.isDestroyed() && v.webContents.isLoading()) }; }), canNew: !tabs.full });
}
function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }
function activePreview() {   // the page the chat wrote that the shown tab holds (kept so the toolbar's Download / Clear data work on it)
  const t = tabs.active(); if (!t || t.kind !== 'preview' || t.src === 'code') return null;
  const html = pages.get(t.title); return html ? { name: t.title, html } : null;
}
function activeTab() {   // THE browser page now shown: Browser mode, Computer / screen features and the page check all go through here
  if (!win || win.isDestroyed() || !frame) return null;   // before the window exists there is no page (the test hook polls until there is one)
  let t = tabs.active();
  if (!t) t = openTab({ url: START_URL });
  return t ? viewOf(t) : null;
}
function normalize(t) {
  t = String(t || '').trim(); if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(t) || /^localhost(:\d+)?(\/.*)?$/.test(t)) return 'https://' + t;
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(t);
}
function openInPane(url) {   // a link from the chat: opens in a new tab (in the shown one when 12 are open)
  const u = normalize(url); if (!u || !/^https?:/i.test(u)) return; showBrowser();
  if (!openTab({ url: u, after: tabs.activeId })) activeTab().webContents.loadURL(u).catch(() => {});
}

// ---------- the tab functions ----------
function saveTabsSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { fs.mkdirSync(path.dirname(tabsFile()), { recursive: true }); fs.writeFileSync(tabsFile(), JSON.stringify(tabs.serialize())); } catch (e) { /* not important */ } }, 400);
}
function loadSavedTabs() { try { return restore(JSON.parse(fs.readFileSync(tabsFile(), 'utf8')), MAX_TABS); } catch (e) { return new Tabs({ max: MAX_TABS }); } }
function makeTabView(tab) {
  if (!frame) return null;   // the window is not made yet
  const v = new WebContentsView({ webPreferences: { session: paneSes, contextIsolation: true, nodeIntegration: false, sandbox: true } });
  v.setBackgroundColor(IDLE); frame.addChildView(v); views.set(tab.id, v);
  const pw = v.webContents;
  googleSignIn.attach(paneSes, pw, paneSes.getUserAgent());   // Google sign-in works in every tab
  // links that want a new window (target=_blank, window.open, Ctrl+click, middle-click) open a new tab
  pw.setWindowOpenHandler(({ url, disposition }) => {
    if (/^https?:/i.test(url) && !openTab({ url, after: tab.id, activate: disposition !== 'background-tab' })) pw.loadURL(url).catch(() => {});   // 12 tabs open: use this one
    return { action: 'deny' };
  });
  // a file page may be opened only from the project folder of the Code task (nothing else on this PC)
  const pageGuard = (e, url) => { if (url.toLowerCase().startsWith(preview.SCHEME + ':') && !(tab.kind === 'preview' && preview.isPageUrl(url, tab.title))) e.preventDefault(); };   // taipage:// only for the page this tab shows
  const fileGuard = (e, url) => { if (/^file:/i.test(url)) { let ok = false; try { const fp = require('url').fileURLToPath(url); ok = (!!projectRoot && inside(projectRoot, fp)) || path.resolve(fp) === path.join(previewDir, 'preview.html'); } catch (x) { ok = false; } if (!ok) e.preventDefault(); } };
  pw.on('will-navigate', fileGuard); pw.on('will-redirect', fileGuard); pw.on('will-navigate', pageGuard); pw.on('will-redirect', pageGuard);
  const where = () => { if (pw.isDestroyed()) return; const u = pw.getURL(); if (!u) return; tabs.update(tab.id, { url: u }); if (tab.kind === 'preview' && (tab.src === 'code' ? !codeKey(u) : !preview.isPageUrl(u, tab.title))) tabs.update(tab.id, { kind: 'web', key: '', title: '', src: '' }); };   // a preview tab that goes to another site becomes an ordinary tab
  for (const ev of ['did-navigate', 'did-navigate-in-page']) pw.on(ev, () => { where(); pushState(); saveTabsSoon(); });
  for (const ev of ['did-start-loading', 'did-stop-loading']) pw.on(ev, () => { if (!pw.isDestroyed()) pushState(); });
  pw.on('page-title-updated', (_e, title) => { if (tab.kind === 'web') tabs.update(tab.id, { title: String(title || '').slice(0, 120) }); pushState(); saveTabsSoon(); });
  pw.on('page-favicon-updated', (_e, icons) => { tabs.update(tab.id, { favicon: icons && /^https?:|^data:image\//i.test(icons[0] || '') ? icons[0] : '' }); pushState(); });
  pw.on('dom-ready', () => { try { pw.setZoomFactor(1); } catch (e) { /* gone */ } });   // pages fill the pane at 100%
  pw.on('before-input-event', inputKeys); rightClick(pw, paneSes);
  const b = paneBounds(); v.setBounds(b); v.setVisible(tab.id === tabs.activeId);
  return v;
}
function paneBounds() {
  const b = win.getContentBounds(), lw = browserVisible ? Math.round(b.width * SPLIT) : b.width, rw = b.width - lw;
  return { x: GLOW, y: GLOW, width: Math.max(0, rw - 2 * GLOW), height: Math.max(0, b.height - TOOLBAR_H - 2 * GLOW) };
}
function viewOf(tab) {   // the page view of a tab; a tab restored from the last run gets its page only when first shown
  let v = views.get(tab.id);
  if (!v) { v = makeTabView(tab); if (v && tab.url) v.webContents.loadURL(tab.url).catch(() => {}); }
  return v;
}
function openTab(o) {
  if (!win || win.isDestroyed() || !frame) return null;   // no tab (and no half-made tab in the list) before the window is ready
  const tab = tabs.open(o); if (!tab) return null;
  if (tabs.evicted) dropView(tabs.evicted.id);
  viewOf(tab); layout(); pushState(); saveTabsSoon();
  return tab;
}
function dropView(id) {
  const v = views.get(id); views.delete(id); if (!v) return;
  try { frame.removeChildView(v); } catch (e) { /* gone */ }
  try { v.webContents.close(); } catch (e) { /* gone */ }
}
function switchTab(id) { if (!tabs.activate(id)) return; viewOf(tabs.get(id)); layout(); pushState(); saveTabsSoon(); }
function closeTab(id) {
  const r = tabs.close(id); if (!r) return;
  dropView(id);
  if (!tabs.list.length) openTab({ url: START_URL }); else { viewOf(tabs.active()); layout(); pushState(); saveTabsSoon(); }
}
function newTab() { showBrowser(); if (openTab({ url: START_URL, after: tabs.activeId }) && toolbar && !toolbar.webContents.isDestroyed()) { toolbar.webContents.focus(); toolbar.webContents.send('tb:focus'); } }
// Ctrl+T new tab, Ctrl+W close, Ctrl+Tab / Ctrl+Shift+Tab next / previous (whichever side of the window has the keyboard, except the chat's own typing)
let synthKeys = 0;   // > 0 while the browser helper presses a key itself (0.6.1): its own Escape must not count as the person pressing Esc to stop it
const synthetic = fn => { synthKeys++; try { return fn(); } finally { synthKeys--; } };
function inputKeys(e, input) {
  if (input.type !== 'keyDown' || synthKeys > 0) return;
  if (agent && (input.key === 'Escape' || (input.control && input.shift && input.key.toLowerCase() === 's'))) { stopTask(); e.preventDefault(); return; }
  const k = input.key.toLowerCase(), main = isMac && k !== 'tab' ? input.meta && !input.control : input.control && !input.meta;   // Mac: Cmd+T and Cmd+W, but Ctrl+Tab
  if (!main || input.alt || !browserVisible) return;
  if (k === 't' && !input.shift) { newTab(); e.preventDefault(); }
  else if (k === 'w' && !input.shift) { const t = tabs.active(); if (t) closeTab(t.id); e.preventDefault(); }
  else if (k === 'tab') { const t = input.shift ? tabs.prev() : tabs.next(); if (t) switchTab(t.id); e.preventDefault(); }
}

// ---------- the task ----------
function emitLeft(ev) { if (left && !left.webContents.isDestroyed()) left.webContents.send('tai:event', ev); }
function startTask(task) {
  if (lastBuilder) lastBuilder.stopServer();
  task = String(task || '').trim();
  if (!task) throw new Error('Tell the AI what to do first.');
  if (task.length > 4000) throw new Error('That is too long. Use fewer words.');
  if (agent) throw new Error('A browser task is already running. Stop it first.');
  showBrowser();
  const taskId = crypto.randomUUID();
  const a = agent = new Agent({ task, taskId, pane: Object.assign(new Pane(() => activeTab().webContents), { synthetic }), net: makeNet(ses), emit: ev => {
    emitLeft(ev);
    if (['done', 'error', 'stopped'].includes(ev.type)) { if (agent === a) agent = null; glow(false); pushState(); }
  } });
  glow(true); pushState();
  setImmediate(() => a.run());
  return taskId;
}
function stopTask() { if (agent) agent.stop(); }

// ---------- Code mode: build a website or small app in a folder on this PC ----------
const PROJECTS_DIR = () => path.join(app.getPath('documents'), 'TrivediAI Projects');
const mapFile = () => path.join(app.getPath('userData'), 'projects.json');
function loadMap() { try { const m = JSON.parse(fs.readFileSync(mapFile(), 'utf8')); return m && typeof m === 'object' ? m : {}; } catch (e) { return {}; } }
function projectFor(chatId, task) {   // one chat = one project folder; the same chat keeps using it
  const id = String(chatId || '').replace(/[^\w-]/g, '').slice(0, 60) || 'chat';
  const map = loadMap(); let dir = map[id];
  if (!dir || !inside(PROJECTS_DIR(), path.resolve(dir))) {
    dir = path.join(PROJECTS_DIR(), safeProjectName(task)); map[id] = dir;
    try { fs.mkdirSync(path.dirname(mapFile()), { recursive: true }); fs.writeFileSync(mapFile(), JSON.stringify(map)); } catch (e) { /* not important */ }
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function showFile(file) { if (!projectRoot || !inside(projectRoot, path.resolve(file))) return Promise.resolve(); return showCodePreview(pathToFileURL(file).href, path.basename(projectRoot)); }
// A Code-mode preview (a project page or a localhost address) opens in its OWN tab and that tab is shown; the person's other tabs are never replaced.
// The same page again reloads that tab. When 12 tabs are open it re-uses a preview tab; it never closes an ordinary tab.
function showCodePreview(url, name) {
  const key = codeKey(url); if (!key) return Promise.resolve();
  showBrowser();
  let tab = tabs.findPreview(key), wc;
  if (tab) {
    switchTab(tab.id); wc = viewOf(tab).webContents;
    if (wc.getURL() === url) wc.reload(); else wc.loadURL(url).catch(() => {});
  } else {
    tab = openTab({ kind: 'preview', src: 'code', key, title: 'Preview: ' + String(name || hostOf(url) || 'page').slice(0, 60), url, after: tabs.activeId, evict: true });
    if (!tab) return Promise.resolve();   // 12 ordinary tabs are open and none is a preview: nothing is replaced
    wc = viewOf(tab).webContents;
  }
  return new Promise(res => {   // the Code helper looks at the page next: wait until it has loaded (at most 10 seconds)
    const done = () => { clearTimeout(t); try { wc.removeListener('did-stop-loading', done); } catch (e) { /* gone */ } res(); }, t = setTimeout(done, 10000);
    if (wc.isDestroyed()) return done(); wc.on('did-stop-loading', done);
  });
}
// Pictures of the page in the pane, as on a computer (1280 wide) and a phone (390 wide), for the AI to check what it built
function capturePanePages() {
  const at = activeTab(); if (!at) return Promise.resolve([]);
  const fit = v => { try { const b = at.getBounds(); return Math.min(1, Math.max(0.2, b.width / v.w)); } catch (e) { return 1; } };
  capturing = true;
  return captureSite(at.webContents, { fit }).finally(() => { capturing = false; layout(); });   // layout() clears the pretend screen again
}
function startCode(task, chatId) {
  task = String(task || '').trim();
  if (!task) throw new Error('Tell the AI what to build first.');
  if (task.length > 6000) throw new Error('That is too long. Use fewer words.');
  if (agent) throw new Error('A task is already running. Stop it first.');
  const root = projectRoot = projectFor(chatId, task);
  if (!approvedCmds.has(root)) approvedCmds.set(root, new Set());
  showBrowser();
  const taskId = crypto.randomUUID();
  const a = agent = new Builder({ task, taskId, root, net: makeNet(ses, 'build'), approved: approvedCmds.get(root), capture: capturePanePages,
    preview: p => { if (p.file) return showFile(p.file); else if (p.url) return showCodePreview(p.url, hostOf(p.url)); },
    emit: ev => {
      emitLeft(ev);
      if (['done', 'error', 'stopped'].includes(ev.type)) { if (agent === a) agent = null; glow(false); pushState(); }
    } });
  lastBuilder = a; glow(true); pushState();
  setImmediate(() => a.run());
  return taskId;
}
let lastBuilder = null;

// ---------- Files mode (0.4.0): the AI works with files and folders on this PC, only inside the folders the person chose ----------
const filesMapFile = () => path.join(app.getPath('userData'), 'files-folders.json');
function loadFilesMap() { try { const m = JSON.parse(fs.readFileSync(filesMapFile(), 'utf8')); return m && typeof m === 'object' ? m : {}; } catch (e) { return {}; } }
function saveFilesMap(m) { try { fs.mkdirSync(path.dirname(filesMapFile()), { recursive: true }); fs.writeFileSync(filesMapFile(), JSON.stringify(m)); } catch (e) { /* not important */ } }
const chatKey = chatId => String(chatId || '').replace(/[^\w-]/g, '').slice(0, 60) || 'chat';
function foldersFor(chatId) {   // the folders chosen for this chat that still exist and are still allowed
  return (loadFilesMap()[chatKey(chatId)] || []).filter(p => typeof p === 'string' && !rootProblem(p) && fs.existsSync(p));
}
function folderNames(list) { const f = new Files({ task: 'x', taskId: 'x', roots: list, net: null, emit: () => {} }); return f.roots.map(r => r.name); }
const filesTasks = new Map();   // finished Files tasks (for "Put everything back"), the last 20
function startFiles(task, chatId) {
  task = String(task || '').trim();
  if (!task) throw new Error('Tell the AI what to do with your files first.');
  if (task.length > 4000) throw new Error('That is too long. Use fewer words.');
  if (agent) throw new Error('A task is already running. Stop it first.');
  const roots = foldersFor(chatId);
  if (!roots.length) throw new Error('Choose a folder for the AI first (press "Choose folder").');
  if (lastBuilder) lastBuilder.stopServer();
  const taskId = crypto.randomUUID();
  const a = agent = new Files({ task, taskId, roots, net: makeNet(ses, 'files'), trash: p => shell.trashItem(p), emit: ev => {
    emitLeft(ev);
    if (['done', 'error', 'stopped'].includes(ev.type)) { if (agent === a) agent = null; pushState(); }
  } });
  filesTasks.set(taskId, a); if (filesTasks.size > 20) filesTasks.delete(filesTasks.keys().next().value);
  pushState();
  setImmediate(() => a.run());
  return taskId;
}
ipcMain.handle('tai:files:start', (e, task, chatId) => { if (!fromLeft(e)) throw new Error('Not allowed.'); return startFiles(task, chatId); });
ipcMain.handle('tai:files:folders', (e, chatId) => { if (!fromLeft(e)) return []; return folderNames(foldersFor(chatId)); });
ipcMain.handle('tai:files:choose', async (e, chatId) => {
  if (!fromLeft(e)) return { folders: [], problem: '' };
  const r = await dialog.showOpenDialog(win, { title: 'Choose a folder for the AI', buttonLabel: 'Choose this folder', properties: ['openDirectory', 'multiSelections'], defaultPath: app.getPath('downloads') });
  const map = loadFilesMap(), k = chatKey(chatId); let list = foldersFor(chatId), problem = '';
  if (!r.canceled) for (const p of r.filePaths) { const why = rootProblem(p); if (why) problem = why; else if (!list.includes(p) && list.length < 5) list.push(p); }
  map[k] = list; saveFilesMap(map);
  return { folders: folderNames(list), problem };
});
ipcMain.handle('tai:files:forget', (e, chatId, name) => {
  if (!fromLeft(e)) return [];
  const list = foldersFor(chatId), names = folderNames(list), map = loadFilesMap(), keep = list.filter((_p, i) => names[i] !== String(name));
  map[chatKey(chatId)] = keep; saveFilesMap(map); return folderNames(keep);
});
ipcMain.handle('tai:files:undo', (e, taskId) => {
  if (!fromLeft(e)) return { error: 'Not allowed.' };
  const f = filesTasks.get(String(taskId || ''));
  if (!f) return { error: 'This cannot be put back any more (the app was closed since).' };
  if (agent) return { error: 'A task is still running. Stop it first.' };
  return f.undo();
});

// ---------- Computer mode (0.3.0): the AI sees the whole screen and uses the mouse and keyboard in any program ----------
let winInput = null, overlay = null;
// A Mac asks the person to allow two things before a program may see the screen and use the mouse. Say it plainly and open the right settings page.
function macPermission() {
  const page = p => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?' + p).catch(() => {});
  if (!systemPreferences.isTrustedAccessibilityClient(true)) { page('Privacy_Accessibility'); throw new Error('Your Mac has to allow this first: in System Settings > Privacy & Security > Accessibility, turn on TrivediAI. Then ask me again.'); }
  if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => {});   // puts TrivediAI in the list
    page('Privacy_ScreenCapture'); throw new Error('Your Mac has to allow this first: in System Settings > Privacy & Security > Screen Recording, turn on TrivediAI. Then close TrivediAI, open it again and ask me again.');
  }
}
function startComputer(task) {
  if (process.platform !== 'win32' && !isMac) throw new Error('Computer mode works on Windows and Mac only.');
  task = String(task || '').trim();
  if (!task) throw new Error('Tell the AI what to do first.');
  if (task.length > 2000) throw new Error('That is too long. Use fewer words.');
  if (agent) throw new Error('A task is already running. Stop it first.');
  if (lastBuilder) lastBuilder.stopServer();
  if (isMac) macPermission();
  if (!winInput) winInput = isMac ? new MacInput() : new WinInput();
  overlay = makeOverlay({ BrowserWindow, screen, globalShortcut, getWin: () => win, onStop: stopTask });
  const taskId = crypto.randomUUID();
  const a = agent = new Computer({ task, taskId, net: makeNet(ses), input: winInput, ui: overlay, screen: { capture: () => capture({ desktopCapturer, screen }) }, emit: ev => {
    emitLeft(ev);
    if (['done', 'error', 'stopped'].includes(ev.type)) { if (agent === a) agent = null; pushState(); }
  } });
  pushState();
  setImmediate(() => a.run());
  return taskId;
}
ipcMain.on('bar:stop', e => { if (overlay && overlay.barContents() && e.sender === overlay.barContents()) stopTask(); });


// ---------- right-click menu (0.6.4): spelling suggestions, Add to dictionary, Cut / Copy / Paste / Select all, Copy link ----------
function rightClick(wc, sess) {
  wc.on('context-menu', (_e, params) => {
    const items = buildItems(params); if (!items.length) return;
    const doIt = { replace: it => wc.replaceMisspelling(it.arg), addword: it => sess.addWordToSpellCheckerDictionary(it.arg), cut: () => wc.cut(), copy: () => wc.copy(), paste: () => wc.paste(), selectAll: () => wc.selectAll(), copyLink: it => clipboard.writeText(it.arg) };
    Menu.buildFromTemplate(items.map(it => it.type === 'separator' ? { type: 'separator' } : { label: it.label, enabled: it.enabled !== false, click: () => { if (doIt[it.action]) doIt[it.action](it); } })).popup({ window: win });
  });
}
function spellOn(sess) { try { sess.setSpellCheckerEnabled(true); sess.setSpellCheckerLanguages(['en-US']); } catch (e) { /* no spell checker here */ } }

// ---------- window ----------
function create() {
  const st = loadState();
  ses = session.fromPartition('persist:tai-main'); paneSes = session.fromPartition('persist:tai-browser');
  for (const [s, allow] of [[ses, ['clipboard-sanitized-write', 'fullscreen', 'media']], [paneSes, ['clipboard-sanitized-write', 'fullscreen']]]) s.setPermissionRequestHandler((_wc, perm, cb) => cb(allow.includes(perm)));
  if (process.env.TAI_E2E === '1') require('./test/e2e-hook').install({ ses, paneSes, get: () => ({ left, pane: activeTab(), toolbar, capturePanePages, tabs, views, showCodePreview }) });   // TEST ONLY (test/e2e-electron.cjs): fake chat page, no real site
  paneSes.protocol.handle(preview.SCHEME, req => { const r = pages.respond(req.url, req.method); return new Response(r.body, { status: r.status, headers: { 'content-type': r.html ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8', 'cache-control': 'no-store' } }); });   // only the pane's own session serves them (never the TrivediAI sign-in)
  // sites like Google refuse sign-in from apps that call themselves "Electron"
  paneSes.setUserAgent(paneSes.getUserAgent().replace(/ Electron\/\S+/, '').replace(/ trivediai-desktop\/\S+/i, '').replace(/ TrivediAI\/\S+/i, ''));

  spellOn(ses); spellOn(paneSes);   // red underline + suggestions in the chat box and in the browser pane
  win = new BaseWindow({ width: st.width || 1400, height: st.height || 900, x: st.x, y: st.y, minWidth: 1000, minHeight: 650, title: 'TrivediAI', backgroundColor: IDLE, icon: path.join(__dirname, 'build', 'icon.png') });
  if (st.max) win.maximize();

  left = new WebContentsView({ webPreferences: { session: ses, preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  toolbar = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'ui', 'toolbar-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  frame = new View(); frame.setBackgroundColor(IDLE);
  for (const v of [left, toolbar]) v.setBackgroundColor(IDLE);   // no white flash while a page loads
  win.contentView.addChildView(left); win.contentView.addChildView(frame); win.contentView.addChildView(toolbar);

  // left: the real chat page. Anything outside trivedipos.com goes to the browser pane.
  const lw = left.webContents;
  lw.setWindowOpenHandler(({ url }) => { if (isTrivedi(url)) lw.loadURL(url); else openInPane(url); return { action: 'deny' }; });
  lw.on('will-navigate', (e, url) => { if (!isTrivedi(url)) { e.preventDefault(); openInPane(url); } });
  rightClick(lw, ses);
  lw.loadURL(HOME);
  lw.on('did-fail-load', (_e, code, desc, url, main) => { if (main && code !== -3) lw.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<body style="font:16px Segoe UI,sans-serif;background:#1f1e1d;color:#f4f1ea;padding:40px"><h2>TrivediAI cannot be reached</h2><p>Check that this computer is online.</p><p><a style="color:#F2B01E" href="' + HOME + '">Try again</a></p></body>')); });

  // right: the browser. Tabs from the last run come back (addresses only); the first run, or an empty list, opens one start tab.
  const saved = loadSavedTabs();
  for (const t of saved.list) tabs.list.push(t); tabs.activeId = saved.activeId; tabs.seq = saved.seq;
  layout();
  activeTab().webContents.setZoomFactor(1);

  toolbar.webContents.loadFile(path.join(__dirname, 'ui', 'toolbar.html')).then(pushState);
  layout(); win.on('resize', layout); win.on('maximize', layout); win.on('unmaximize', layout); win.on('enter-full-screen', layout); win.on('leave-full-screen', layout);
  let t; win.on('resize', () => { clearTimeout(t); t = setTimeout(saveState, 500); }); win.on('move', () => { clearTimeout(t); t = setTimeout(saveState, 500); });
  win.on('close', () => { quitting = true; saveState(); stopTask(); try { if (winInput) winInput.close(); } catch (e) { /* ok */ } if (lastBuilder) lastBuilder.stopServer(); });
  win.on('closed', () => { for (const v of [left, toolbar, ...views.values()]) { try { v.webContents.close(); } catch (e) { /* gone */ } } win = null; });

  // Esc and Ctrl+Shift+S stop the task, whichever side has the keyboard
  left.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && agent && (input.key === 'Escape' || (input.control && input.shift && input.key.toLowerCase() === 's'))) { stopTask(); e.preventDefault(); } });
  toolbar.webContents.on('before-input-event', inputKeys);   // the tab views are wired in makeTabView
  buildMenu();
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'TrivediAI', submenu: [
      ...(isMac ? [{ role: 'about' }, { type: 'separator' }] : []),
      { label: 'Stop the AI', accelerator: 'CommandOrControl+Shift+S', click: stopTask },
      { label: 'Hide or show the browser', accelerator: 'CommandOrControl+B', click: () => { if (browserVisible) hideBrowser(); else showBrowser(); } },
      { label: 'Open the chat page again', click: () => left.webContents.loadURL(HOME) },
      { type: 'separator' }, ...(isMac ? [{ role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }] : []), { role: 'quit', label: isMac ? 'Quit TrivediAI' : 'Quit' } ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    ...(isMac ? [{ label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'front' }] }] : []),
  ]));
}

// ---------- the buttons the chat page may press (only from trivedipos.com) ----------
ipcMain.on('tai:version', e => { e.returnValue = fromLeft(e) ? app.getVersion() : ''; });
ipcMain.handle('tai:start', (e, task) => { if (!fromLeft(e)) throw new Error('Not allowed.'); return startTask(task); });
ipcMain.handle('tai:code:start', (e, task, chatId) => { if (!fromLeft(e)) throw new Error('Not allowed.'); if (lastBuilder) lastBuilder.stopServer(); return startCode(task, chatId); });
ipcMain.handle('tai:code:folder', (e, chatId) => { if (!fromLeft(e)) return; const map = loadMap(), id = String(chatId || '').replace(/[^\w-]/g, '').slice(0, 60), dir = map[id]; if (dir && inside(PROJECTS_DIR(), path.resolve(dir)) && fs.existsSync(dir)) shell.openPath(dir); });
ipcMain.handle('tai:code:preview', (e, chatId) => {
  if (!fromLeft(e)) return false;
  const map = loadMap(), id = String(chatId || '').replace(/[^\w-]/g, '').slice(0, 60), dir = map[id];
  if (!dir || !inside(PROJECTS_DIR(), path.resolve(dir))) return false;
  projectRoot = dir; for (const f of ['index.html', 'public/index.html', 'dist/index.html']) { const p = path.join(dir, f); if (fs.existsSync(p)) { showFile(p); return true; } }
  return false;
});
ipcMain.handle('tai:computer:start', (e, task) => { if (!fromLeft(e)) throw new Error('Not allowed.'); return startComputer(task); });
ipcMain.handle('tai:stop', e => { if (fromLeft(e)) stopTask(); });
ipcMain.handle('tai:reply', (e, r) => { if (fromLeft(e) && agent && r && r.taskId === agent.taskId) agent.reply({ yes: r.yes, always: r.always, text: r.text, done: r.done }); });
ipcMain.handle('tai:show', e => { if (fromLeft(e)) showBrowser(); });
ipcMain.handle('tai:hide', e => { if (fromLeft(e)) hideBrowser(); });
const previewDir = path.join(os.tmpdir(), 'trivediai-preview');   // Dec 19 2026: pages the chat wrote ("Open preview"); the pane may open only this one file besides the project folder
ipcMain.handle('tai:preview-html', (e, html, name) => {
  if (!fromLeft(e)) return false;
  try {
    const nm = preview.cleanName(name), url = pages.set(nm, html); if (!url) return false;
    showBrowser();
    const same = tabs.findPreview(preview.slugFor(nm));   // the same page name re-uses its tab; another page opens a new one
    if (same) {
      switchTab(same.id); const wc = activeTab().webContents;
      if (preview.isPageUrl(wc.getURL(), nm)) wc.reload(); else wc.loadURL(url).catch(() => {});
    } else if (!openTab({ kind: 'preview', key: preview.slugFor(nm), title: nm, url, after: tabs.activeId, evict: true })) return false;   // own address per page name = own saved data
    pushState(); return true;
  } catch (x) { return false; }
});
ipcMain.handle('tai:open', (e, url) => { if (fromLeft(e)) openInPane(url); });
function clearPageData() {   // the toolbar's "Clear data": forget what this page saved (only this page's address)
  const pv = activePreview(); if (!pv) return;
  dialog.showMessageBox(win, { type: 'question', buttons: ['Clear data', 'Cancel'], defaultId: 1, cancelId: 1, title: 'TrivediAI', message: 'Forget the data "' + pv.name + '" saved?', detail: 'Only this page is cleared. Other pages keep theirs.' })
    .then(r => r.response === 0 ? paneSes.clearStorageData({ origin: preview.originFor(pv.name) }).then(() => activeTab().webContents.reload()) : null).catch(() => {});
}
function savePreviewAs() {   // the toolbar's Download: save the page on this PC only when the person wants it
  const pv = activePreview(); if (!pv) return;
  dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), preview.downloadName(pv.name)), filters: [{ name: 'Web page', extensions: ['html'] }] })
    .then(r => { if (!r.canceled && r.filePath) fs.writeFileSync(r.filePath, pv.html, 'utf8'); }).catch(() => {});
}
// the toolbar's buttons
ipcMain.on('tb:cmd', (e, name, arg) => {
  if (!toolbar || e.sender !== toolbar.webContents) return;
  const wc = activeTab().webContents;
  if (name === 'back') { if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
  else if (name === 'forward') { if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }
  else if (name === 'reload') wc.reload();
  else if (name === 'go') { const u = normalize(arg); if (u) wc.loadURL(u).catch(() => {}); wc.focus(); }
  else if (name === 'hide') hideBrowser();
  else if (name === 'download') savePreviewAs();
  else if (name === 'cleardata') clearPageData();
  else if (name === 'stop') stopTask();
  else if (name === 'tab-new') newTab();
  else if (name === 'tab-close') closeTab(String(arg));
  else if (name === 'tab-switch') switchTab(String(arg));
});

// ---------- updates (from our own GitHub release, nothing else is sent anywhere) ----------
function updates() {
  if (!app.isPackaged) return;
  let autoUpdater; try { ({ autoUpdater } = require('electron-updater')); } catch (e) { return; }
  autoUpdater.setFeedURL({ provider: 'generic', url: UPDATE_URL });
  autoUpdater.autoDownload = true; autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', async info => {
    const r = await dialog.showMessageBox(win, { type: 'info', buttons: ['Restart to update', 'Later'], defaultId: 0, cancelId: 1, title: 'TrivediAI update', message: 'A new version of TrivediAI is ready (' + info.version + ').', detail: 'Restart now to use it. Your chats are kept.' });
    if (r.response === 0) { quitting = true; autoUpdater.quitAndInstall(); }
  });
  autoUpdater.on('error', () => { /* try again later */ });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  check(); setInterval(check, 6 * 60 * 60 * 1000);
}

app.whenReady().then(() => { if (!app.hasSingleInstanceLock()) return; create(); updates(); });
app.on('window-all-closed', () => app.quit());
