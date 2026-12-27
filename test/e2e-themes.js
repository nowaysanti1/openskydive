'use strict';
// Páscoa e Halloween na app real, com datas simuladas dentro deste processo (o relógio do PC não muda). Uso: electron test/e2e-themes.js <pasta> <easter|halloween>
const { app, BrowserWindow, safeStorage, nativeImage } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const data = path.resolve(process.argv[2]), id = process.argv[3];
const T = { easter: { name: 'Rita', before: [2027, 2, 13, 23, 59, 57], mid: [2027, 2, 20, 9], day: [2027, 2, 28, 9], late: [2027, 2, 29, 23, 59, 57], hello: 'Feliz Páscoa, Rita!', logo: /pascoa/, want: 10 },
  halloween: { before: [2027, 8, 30, 23, 59, 57], mid: [2027, 9, 15, 9], day: [2027, 9, 31, 9], late: [2027, 9, 31, 23, 59, 57], hello: 'Feliz Halloween, Rita!', logo: /halloween/, want: 5 } }[id];
process.env.OPENSKYDIVE_DATA = data; process.env.OPENSKYDIVE_CHROME = 'off';
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
fs.mkdirSync(data, { recursive: true });
Object.defineProperty(app, 'isPackaged', { value: true }); app.setLoginItemSettings = () => {}; app.getLoginItemSettings = () => ({ openAtLogin: false, launchItems: [] });
const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + shift); } static now() { return RealDate.now() + shift; } };
const goTo = (a) => { shift = new RealDate(...a).getTime() - RealDate.now(); };
const { WinHelper } = require('../src/winhelper');
const spoken = [], realCall = WinHelper.prototype.call;
WinHelper.prototype.call = function (op, a) { if (op === 'tts') spoken.push(a.text); if (op === 'calls') { this.start(); return Promise.resolve(true); } return realCall.call(this, op, a); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (what, fn, ms = 8000) => { const end = RealDate.now() + ms; while (RealDate.now() < end) { if (await fn()) { console.log('ok:', what); return; } await sleep(80); } throw new Error(`Demorou demais: ${what}`); };
const check = (ok, what) => { if (!ok) throw new Error(what); console.log('ok:', what); };
app.whenReady().then(async () => {
  goTo(T.before.with(3, 20).with(4, 0));
  const { SEASONS } = require('../ui/season'), mine = { main: '#33aa77', wave: '#aa66ff', background: '#20104a', size: 'normal', dim: 80, image: false };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ language: 'pt', provider: 'groq', ready: { groq: true }, models: { groq: 'openai/gpt-oss-120b' }, voice: 'windows', wakeMode: 'always', appearance: mine, keys: { groq: safeStorage.encryptString('gsk_teste').toString('base64') } }));
  fs.writeFileSync(path.join(data, 'memory.dat'), safeStorage.encryptString(JSON.stringify({ name: 'Rita', facts: [] })));
  const saved = () => JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8'));
  await wait('janelas', () => BrowserWindow.getAllWindows().length > 1, 20000);
  const find = (f) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(f));
  await wait('indicador', () => find('overlay.html') && find('index.html'));
  const w = find('index.html'), o = find('overlay.html'), errors = [];
  w.webContents.setAudioMuted(true);
  for (const x of [w, o]) x.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  const js = (c) => w.webContents.executeJavaScript(c), oj = (c) => o.webContents.executeJavaScript(c);
  const shot = async (n, x = w) => { await sleep(500); fs.writeFileSync(path.join(data, `${n}.png`), (await x.webContents.capturePage()).toPNG()); };
  const night = () => js(`document.documentElement.style.getPropertyValue('--night')`), logo = () => js(`document.querySelector('.side-top img').getAttribute('src')`);
  const bg = SEASONS[id].colors.background;
  await wait('conversa', () => js(`!document.getElementById('talk').hidden && document.getElementById('status').textContent!==t('s_loading')`), 60000);
  w.setContentSize(1180, 760);
  check(await night() === mine.background && /logo\.svg/.test(await logo()), 'na véspera: aspeto dele');
  goTo(T.before); await wait('começa à meia-noite com a app aberta', async () => T.logo.test(await logo()) && await night() === bg, 7000);
  check(T.logo.test(await oj(`document.getElementById('logo').getAttribute('src')`)) && !await oj(`document.getElementById('lights').hidden`), 'indicador também');
  goTo(T.mid); await js(`focused = true; fallSnow()`); await wait('fundo animado', () => js(`flakes.length >= ${T.want}`)); await sleep(1500);
  check(await js(`getComputedStyle(document.getElementById('snow')).pointerEvents==='none'`), 'não apanha cliques'); await shot('1-conversa');
  o.showInactive(); await shot('2-indicador', o);
  const notes = await js(`(()=>{const C=audioContext(),make=C.createOscillator.bind(C),f=[];C.createOscillator=()=>{const x=make();f.push(x);return x};chime();delete C.createOscillator;return f.map((x)=>Math.round(x.frequency.value))})()`);
  check(notes.length === 9 && notes[0] === SEASONS[id].notes[0][0], 'toque próprio da festa');
  // Gasto de processador da janela, com a animação à vista
  const pid = w.webContents.getOSProcessId(), cpu = async (ms) => { app.getAppMetrics(); await sleep(ms); return app.getAppMetrics().find((m) => m.pid === pid).cpu.percentCPUUsage; };
  await js(`focused = true; fallSnow()`); const on = await cpu(8000); await js(`document.getElementById('party').click()`); await wait('botão: aspeto normal', async () => await night() === mine.background); await js(`focused = true`); const off = await cpu(8000);
  console.log(`  processador da janela: ${on.toFixed(1)}% com a festa, ${off.toFixed(1)}% normal`);
  await js(`document.getElementById('party').click()`); await wait('volta à festa', async () => await night() === bg);
  // Páginas, com a imagem da pessoa por baixo
  const px = Buffer.alloc(320 * 200 * 4); for (let i = 0; i < px.length; i += 4) { px[i] = i % 255; px[i + 1] = 120; px[i + 2] = 200; px[i + 3] = 255; }
  await js(`document.getElementById('open-setup').click();document.getElementById('tab-look').click()`); await shot('3-definicoes');
  const hint = await js(`document.getElementById('season-hint').textContent`); check(hint.includes(SEASONS[id].title[0]), 'Definições dizem que festa é');
  await js(`document.getElementById('continue').click()`); await sleep(800); await js(`backgroundUrl='${nativeImage.createFromBitmap(px, { width: 320, height: 200 }).toDataURL()}';paint(withParty({...config.appearance,image:true},config.party))`); await shot('4-com-imagem'); await js(`backgroundUrl=null;renderLook()`);
  // Animações reduzidas
  await w.webContents.debugger.attach('1.3'); await w.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await wait('com animações reduzidas, o fundo pára', () => js(`document.getElementById('snow').hidden && flakes.length===0`)); await w.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [] }); w.webContents.debugger.detach();
  goTo(T.day); await wait('no dia, deseja boa festa', () => spoken.includes(T.hello), 12000); await sleep(2500); check(spoken.filter((x) => x === T.hello).length === 1, 'uma vez só');
  goTo(T.late); await wait('acaba à meia-noite', async () => /logo\.svg/.test(await logo()) && await night() === mine.background, 7000);
  check(JSON.stringify(saved().appearance) === JSON.stringify(mine), 'as cores dele ficaram iguais'); check(await js(`document.getElementById('party').hidden`), 'botão desaparece');
  check(!errors.length, `sem erros ${errors.join('; ')}`);
  console.log('TUDO OK', id); app.quit();
}).catch((e) => { console.log('FALHOU', id, e.stack); app.exit(1); });
require('./enter'); require('../src/main.js');
