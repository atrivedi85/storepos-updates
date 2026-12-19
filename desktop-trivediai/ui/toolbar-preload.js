'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('tb', {
  cmd: (name, arg) => ipcRenderer.send('tb:cmd', String(name), arg == null ? '' : String(arg)),
  onFocus: cb => ipcRenderer.on('tb:focus', () => cb()),
  onState: cb => ipcRenderer.on('tb:state', (_e, s) => cb(s)),
});
