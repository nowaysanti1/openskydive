'use strict';
// Plugin do YouTube a sério: pesquisa e abre o primeiro vídeo no Chrome próprio, sem som. Uso: node test/live-plugin.js <pasta>
const fs = require('node:fs'), path = require('node:path');
const { Browser } = require('../src/browser'), { WinHelper } = require('../src/winhelper'), { createTools } = require('../src/tools'), { createPlugins, DEFAULT_PLUGINS } = require('../src/plugins');
const dir = path.resolve(process.argv[2]), T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1), ...a), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(dir, { recursive: true });
const c = new WinHelper('control.ps1'), h = new WinHelper();
const browser = new Browser({ profile: path.join(dir, 'chrome'), args: ['--mute-audio'], hold: (pid) => c.call('hold', { pid, ms: 2500 }), showTab: (pid) => c.call('last-tab', { pid }) });
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() };
const tools = createTools({ helper: h, onAction() {}, openExternal: async () => { throw new Error('externo'); }, makePlugins: (d) => createPlugins({ ...d, dir, safeStorage: safe, config: { data: { plugins: DEFAULT_PLUGINS, mcp: [] } }, onTimer() {}, chromeOk: () => browser.available }),
  controlDeps: { helper: c, browser, stopKey: 135, ui: { cursor: async () => {}, mouse: () => null, numbers() {}, controlling() {}, avoid() {} } } });
(async () => {
  log('teste do plugin', JSON.stringify(await tools.plugins.test('youtube')));
  for (const q of ['lofi hip hop', 'fado Mariza']) {
    tools.beginTurn(`toca ${q} no YouTube`); const r = await tools.runTool('play_youtube', { query: q }); tools.endTurn();
    log(r.text); await sleep(3500);
    const i = await browser.page('info'); log(i.title, i.url);
    fs.writeFileSync(path.join(dir, `yt-${q.slice(0, 4)}.jpg`), Buffer.from(await browser.shot(), 'base64'));
    if (!/youtube\.com\/(watch|shorts)/.test(i.url)) throw new Error('não abriu um vídeo');
  }
  log('YOUTUBE OK');
})().catch((e) => { log('FALHOU', e.message); process.exitCode = 1; }).finally(async () => { tools.plugins.stop(); browser.close(); await sleep(1800); c.stop(); h.stop(); process.exit(); });
