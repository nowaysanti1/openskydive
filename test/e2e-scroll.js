'use strict';
// Clicar em qualquer escolha das definições não pode arrastar a app inteira para cima. Os cliques são enviados à janela do teste; o rato da pessoa não se mexe.
// Uso: electron test/e2e-scroll.js <pasta de dados>
const { app, BrowserWindow, globalShortcut } = require('electron'), fs = require('node:fs'), path = require('node:path');
const data = path.resolve(process.argv[2]); fs.mkdirSync(data, { recursive: true }); process.env.OPENSKYDIVE_DATA = data; process.env.OPENSKYDIVE_CHROME = 'off'; app.setPath('userData', data);
app.commandLine.appendSwitch('use-fake-device-for-media-stream'); app.commandLine.appendSwitch('use-fake-ui-for-media-stream'); app.commandLine.appendSwitch('mute-audio'); globalShortcut.register = () => true;
const { WinHelper } = require('../src/winhelper'); WinHelper.prototype.call = async (op) => (['apps', 'windows', 'voices', 'gpus'].includes(op) ? [] : true);
const realFetch = globalThis.fetch; globalThis.fetch = async (url, o) => { if (/127\.0\.0\.1|localhost/.test(String(url))) return realFetch(url, o); throw new Error('o teste não usa a internet'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), wait = async (what, fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await sleep(50); } throw new Error(`Demorou demais: ${what}`); };
app.whenReady().then(async () => {
  const find = () => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html')); await wait('app', find); const w = find(), wc = w.webContents, js = (c) => wc.executeJavaScript(c); await wait('página', () => js('!!config')); await js(`document.getElementById('open-setup')?.click()`); await sleep(300);
  const bad = []; let n = 0;
  for (const [W, H] of [[980, 780], [420, 640]]) {
    w.setContentSize(W, H); await sleep(250);
    for (const tab of await js(`[...document.querySelectorAll('[data-tab]')].map((b)=>b.dataset.tab)`)) {
      await js(`openTab(${JSON.stringify(tab)})`); await sleep(220);
      const count = await js(`(window.todo=[...document.querySelectorAll('.pane.open label')].filter((l)=>l.querySelector('input[type=radio],input[type=checkbox]')&&l.getClientRects().length&&!l.querySelector('input').disabled)).length`);
      for (let i = 0; i < count; i++) {
        const p = await js(`(()=>{const l=todo[${i}];if(!l.isConnected||!l.getClientRects().length)return null;const s=document.getElementById('setup'),r0=l.getBoundingClientRect();s.scrollTop+=r0.top-innerHeight/2;const r=l.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),name:l.textContent.trim().slice(0,30)}})()`);
        if (!p) continue; n++;
        for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
        await sleep(45);
        const up = await js(`(()=>{const v=[document.documentElement.scrollTop,document.body.scrollTop,document.getElementById('app').scrollTop,-Math.round(document.getElementById('app').getBoundingClientRect().top)];document.documentElement.scrollTop=document.body.scrollTop=0;return Math.max(...v)})()`);
        if (up) bad.push(`${W}px ${tab}: ${p.name} (${up})`);
      }
      if (tab === 'perms') { await js(`document.querySelector('[name=pointer][value=user]').focus();document.querySelector('[name=pointer][value=user]').click()`); await sleep(150); fs.writeFileSync(path.join(data, `perms-${W}.png`), (await wc.capturePage()).toPNG()); if (await js('document.documentElement.scrollTop')) bad.push(`${W}px teclado`); await js('document.documentElement.scrollTop=0'); }
    }
  }
  // Mesmo que alguma coisa peça para arrastar a página toda, ela não sai do sítio.
  await js(`document.documentElement.scrollTop=400;document.body.scrollTop=400`); if (await js('document.documentElement.scrollTop+document.body.scrollTop')) bad.push('a página toda ainda se deixa arrastar');
  console.log(`${n} cliques`); if (n < 40) throw new Error('poucos cliques: o teste não está a ver as escolhas'); if (bad.length) throw new Error(`${bad.length} arrastaram a app:\n  ${bad.slice(0, 14).join('\n  ')}`); console.log('SCROLL OK'); app.exit(0);
}).catch((e) => { console.log('FALHOU', e.message); app.exit(1); });
{ const { Config } = require('../src/config'), { safeStorage } = require('electron'); app.whenReady().then(() => { const c = new Config(data, safeStorage); c.data.language = 'pt'; c.accept('groq', 'gsk_inventada', { models: ['openai/gpt-oss-120b'], model: 'openai/gpt-oss-120b' }); c.save(); require('./enter'); require('../src/main.js'); }); }
