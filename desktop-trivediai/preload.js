'use strict';
// Gives the TrivediAI chat page (left side) a small, fixed set of buttons into the app. Nothing else.
const { contextBridge, ipcRenderer } = require('electron');
if (location.origin === 'https://trivedipos.com') {
  const subs = new Set();
  ipcRenderer.on('tai:event', (_e, ev) => { subs.forEach(cb => { try { cb(ev); } catch (e) { /* page's problem */ } }); });
  contextBridge.exposeInMainWorld('trivediDesktop', {
    version: ipcRenderer.sendSync('tai:version'),
    start: task => ipcRenderer.invoke('tai:start', String(task || '')),
    stop: () => ipcRenderer.invoke('tai:stop'),
    reply: r => ipcRenderer.invoke('tai:reply', { taskId: String(r && r.taskId || ''), yes: r && r.yes === undefined ? undefined : !!(r && r.yes), always: !!(r && r.always), text: r && r.text != null ? String(r.text) : undefined, done: !!(r && r.done) }),
    onEvent: cb => { if (typeof cb === 'function') subs.add(cb); return () => subs.delete(cb); },
    code: {   // Code mode: build in a folder on this PC
      start: (task, chatId) => ipcRenderer.invoke('tai:code:start', String(task || ''), String(chatId || '')),
      openFolder: chatId => ipcRenderer.invoke('tai:code:folder', String(chatId || '')),
      preview: chatId => ipcRenderer.invoke('tai:code:preview', String(chatId || '')),
    },
    computer: {   // Computer mode: the AI uses the mouse and keyboard on this PC (events, reply and stop are the same as for Browser mode)
      start: (task, chatId) => ipcRenderer.invoke('tai:computer:start', String(task || ''), String(chatId || '')),
    },
    files: {   // Files mode: the AI works with files and folders on this PC, only in the folders the person chose
      start: (task, chatId) => ipcRenderer.invoke('tai:files:start', String(task || ''), String(chatId || '')),
      chooseFolder: chatId => ipcRenderer.invoke('tai:files:choose', String(chatId || '')),
      folders: chatId => ipcRenderer.invoke('tai:files:folders', String(chatId || '')),
      forget: (chatId, name) => ipcRenderer.invoke('tai:files:forget', String(chatId || ''), String(name || '')),
      undo: taskId => ipcRenderer.invoke('tai:files:undo', String(taskId || '')),
    },
    showBrowser: () => ipcRenderer.invoke('tai:show'),
    hideBrowser: () => ipcRenderer.invoke('tai:hide'),
    previewHtml: (html, name) => ipcRenderer.invoke('tai:preview-html', String(html || ''), String(name || '')),   // a web page the chat wrote: shown in the browser pane on the right
    openUrl: url => ipcRenderer.invoke('tai:open', String(url || '')),
  });
}
