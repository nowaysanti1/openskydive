'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('overlay', {
  stop: () => ipcRenderer.send('overlay-stop'),
  open: () => ipcRenderer.send('overlay-open'),
  onData: (fn) => ipcRenderer.on('overlay', (e, d) => fn(d)),
});
