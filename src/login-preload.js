'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const invoke = (n) => (...a) => ipcRenderer.invoke(`login-${n}`, ...a);
contextBridge.exposeInMainWorld('gate', { info: invoke('info'), login: invoke('login'), auto: invoke('auto'), create: invoke('create'), recover: invoke('recover'), enter: invoke('enter'), copy: invoke('copy'), social: invoke('social'), stop: invoke('stop'), github: invoke('github'), on: (fn) => { for (const n of ['social', 'ring']) ipcRenderer.on(`login-${n}`, (e, v) => fn(n, v)); } });
