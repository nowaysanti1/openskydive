'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('overlay', {
  stop: () => ipcRenderer.send('overlay-stop'),
  resume: () => ipcRenderer.send('overlay-resume'),
  press: (phase) => ipcRenderer.send('overlay-press', phase),
  open: () => ipcRenderer.send('overlay-open'),
  onData: (fn) => ipcRenderer.on('overlay', (e, d) => fn(d)),
});
