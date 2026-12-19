'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('bar', { stop: () => ipcRenderer.send('bar:stop') });
