'use strict';
// Texto de um PDF com o leitor que já vem no Chromium, numa janela escondida, fechada em si mesma e sem internet.
const { BrowserWindow, session } = require('electron');
const { pathToFileURL } = require('node:url');
const nap = (ms) => new Promise((r) => setTimeout(r, ms)), fail = (code) => Object.assign(new Error(code), { code });
let n = 0;
async function readPdf(file, ms = 25_000) {
  const url = pathToFileURL(file).href, s = session.fromPartition(`sky-pdf-${++n}`); // só em memória
  s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !(d.url === url || /^(?:chrome-extension|chrome|blob|data|devtools):/.test(d.url)) }));
  s.setPermissionRequestHandler((w, p, cb) => cb(false)); s.setPermissionCheckHandler(() => false); s.on('will-download', (e) => e.preventDefault());
  const w = new BrowserWindow({ show: false, width: 600, height: 800, skipTaskbar: true, focusable: false, webPreferences: { session: s, plugins: true, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault()); w.webContents.setAudioMuted(true);
    w.loadURL(url).catch(() => {}); // o leitor troca a página pela dele, e isso conta como falha
    const end = Date.now() + ms;
    while (Date.now() < end) {
      await nap(80);
      const f = w.webContents.mainFrame.framesInSubtree.find((x) => x.url.startsWith('chrome-extension://')); if (!f) continue;
      const r = await Promise.race([nap(Math.max(1, end - Date.now())), f.executeJavaScript(`(async () => {
        const v = document.querySelector('pdf-viewer'); if (!v) return null;
        if (v.shadowRoot && v.shadowRoot.querySelector('viewer-password-dialog')) return { code: 'password' };
        if (v.loadState_ === 'failed') return { code: 'bad' };
        const p = v.pluginController_; if (v.loadState_ !== 'success' || !p) return null;
        p.selectAll(); const x = await p.getSelectedText(); return { text: x.selectedText, pages: v.docLength_ || 0 };
      })()`).catch(() => null)]);
      if (r?.code) throw fail(r.code);
      if (r) return r;
    }
    throw fail('bad');
  } finally { if (!w.isDestroyed()) w.destroy(); }
}
module.exports = { readPdf };
