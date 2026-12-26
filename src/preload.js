'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const invoke = (n) => (...a) => ipcRenderer.invoke(n, ...a);
const send = (n) => (...a) => ipcRenderer.send(n, ...a);
contextBridge.exposeInMainWorld('sky', {
  init: invoke('init'), testKey: invoke('test-key'), forgetKey: invoke('forget-key'), settings: invoke('settings'),
  warmUp: invoke('warm-up'), keyPage: invoke('key-page'),
  pcCheck: invoke('pc-check'), prepareLocal: invoke('prepare-local'), cancelLocal: invoke('cancel-local'), memory: invoke('memory'), userName: invoke('user-name'),
  startup: invoke('startup'), background: invoke('background'), pickBackground: invoke('pick-background'), removeBackground: invoke('remove-background'), resetAppearance: invoke('reset-appearance'),
  mic: send('mic'), frame: send('frame'), text: send('text'), stop: send('stop'), talking: send('talking'), newChat: send('new-chat'), playbackDone: send('playback-done'),
  onEvent: (fn) => ipcRenderer.on('event', (e, m) => fn(m)),
});
