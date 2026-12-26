'use strict';
// O exemplo real: abre o YouTube no Chrome próprio e clica no segundo vídeo. Precisa de internet. Uso: node test/live-youtube.js <pasta>
const fs = require('node:fs'), path = require('node:path');
const { Browser } = require('../src/browser'), { WinHelper } = require('../src/winhelper'), { createTools } = require('../src/tools');
const dir = path.resolve(process.argv[2]), T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1), ...a), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = new WinHelper('control.ps1'), h = new WinHelper();
const browser = new Browser({ profile: path.join(dir, 'chrome'), args: ['--mute-audio'], hold: (pid) => c.call('hold', { pid, ms: 2500 }), showTab: (pid) => c.call('last-tab', { pid }) });
const tools = createTools({ helper: h, onAction() {}, openExternal: async () => { throw new Error('externo'); }, controlDeps: { helper: c, browser, stopKey: 135, ui: { cursor: async () => {}, mouse: () => null, numbers() {}, controlling() {}, avoid() {} } } });
const say = async (t, name, input) => { tools.beginTurn(t); const r = await tools.runTool(name, input); tools.endTurn(); log(t, '=>', r.text.slice(0, 110), '|', r.label || ''); return r; };
const shot = async (n) => fs.writeFileSync(path.join(dir, `${n}.jpg`), Buffer.from(await browser.shot(), 'base64'));
(async () => {
  fs.mkdirSync(dir, { recursive: true });
  await say('abre uma aba do YouTube no Chrome', 'open_website', { url: 'https://www.youtube.com/' }); await shot('y1');
  await say('clica em Rejeitar tudo', 'click', { target: 'Rejeitar tudo' }); await sleep(2500);
  await say('clica em Pesquisar', 'click', { target: 'campo', which: 1 }); await say('escreve lofi hip hop', 'type_text', { text: 'lofi hip hop' }); await say('carrega em Enter', 'press_key', { key: 'enter' }); await sleep(3500); log((await browser.page('info')).url); await shot('y2');
  await say('clica no segundo vídeo', 'click', { target: 'vídeo', which: 2 }); await sleep(3500); log((await browser.page('info')).title, (await browser.page('info')).url); await shot('y3');
})().catch((e) => log('FALHOU', e.message)).finally(async () => { browser.close(); await sleep(1800); c.stop(); h.stop(); process.exit(); });
