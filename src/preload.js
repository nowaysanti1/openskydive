'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const invoke = (n) => (...a) => ipcRenderer.invoke(n, ...a);
const send = (n) => (...a) => ipcRenderer.send(n, ...a);
contextBridge.exposeInMainWorld('sky', {
  init: invoke('init'), testKey: invoke('test-key'), forgetKey: invoke('forget-key'), settings: invoke('settings'),
  warmUp: invoke('warm-up'), keyPage: invoke('key-page'),
  pcCheck: invoke('pc-check'), prepareLocal: invoke('prepare-local'), cancelLocal: invoke('cancel-local'), memory: invoke('memory'), userName: invoke('user-name'), userSay: invoke('user-say'), party: invoke('party'), god: invoke('god'),
  startup: invoke('startup'), background: invoke('background'), pickBackground: invoke('pick-background'), removeBackground: invoke('remove-background'), resetAppearance: invoke('reset-appearance'),
  mic: send('mic'), learnMic: invoke('mic-learn'), known: invoke('known'), game: invoke('game'), file: invoke('file'), translator: invoke('translator'), update: invoke('update'), diagnostics: invoke('diagnostics'), account: invoke('account'), frame: send('frame'), hold: send('hold'), text: send('text'), stop: send('stop'), talking: send('talking'), newChat: send('new-chat'), playbackDone: send('playback-done'),
  shortcut: invoke('shortcut'), voices: invoke('voices'), tryVoice: invoke('try-voice'), wake: send('wake'), pause: send('pause'), resume: send('resume'), callCandidates: invoke('call-candidates'),
  chats: invoke('chats'), openChat: invoke('chat-open'), removeChat: invoke('chat-remove'), clearChats: invoke('chats-clear'), exportChats: invoke('chats-export'),
  plugins: invoke('plugins'), togglePlugin: invoke('plugin-toggle'), testPlugin: invoke('plugin-test'), askPlugin: invoke('plugin-ask'), addPlugin: invoke('plugin-add'), removePlugin: invoke('plugin-remove'), removeNote: invoke('note-remove'), cancelTimer: invoke('timer-cancel'),
  onEvent: (fn) => ipcRenderer.on('event', (e, m) => fn(m)),
});
