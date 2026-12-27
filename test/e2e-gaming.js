'use strict';
// Modo Gaming na app real: o que larga, o que gasta antes e depois, o microfone só pelo atalho e tudo reposto no fim. O jogo e os programas a fechar são simulados; nenhuma janela da pessoa é tocada.
// Uso: electron test/e2e-gaming.js <pasta> <modelos> <modo|sozinho> (as duas partes podem correr ao mesmo tempo)
const { app, BrowserWindow, safeStorage, dialog, Notification, globalShortcut } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), { spawn } = require('node:child_process');
const data = path.resolve(process.argv[2]), part = process.argv[4] || 'modo';
process.env.OPENSKYDIVE_DATA = data; process.env.OPENSKYDIVE_CHROME = 'off';
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
fs.mkdirSync(data, { recursive: true });
if (process.argv[3]) fs.cpSync(process.argv[3], path.join(data, 'models'), { recursive: true });
Object.defineProperty(app, 'isPackaged', { value: true }); app.setLoginItemSettings = () => {}; app.getLoginItemSettings = () => ({ openAtLogin: false, launchItems: [] });
globalShortcut.register = () => true; // não ocupa o atalho verdadeiro
const toasts = []; Notification.isSupported = () => true; Notification.prototype.show = function () { toasts.push(this.body); };
const { WinHelper } = require('../src/winhelper');
const spoken = [], closed = [], real = WinHelper.prototype.call; let front = { pid: 1, path: 'C:\\x\\nada.exe', full: false }, fakeApps = false, wins = [];
WinHelper.prototype.call = function (op, a) {
  if (op === 'tts') spoken.push(a.text);
  if (op === 'calls') return Promise.resolve(true);
  if (op === 'game' && a.what === 'front') return Promise.resolve(front);
  if (op === 'status' && fakeApps) return Promise.resolve({ apps: [{ name: 'photoshop', label: 'Photoshop', memory: 9e8 }, { name: 'MsMpEng', label: 'Antimalware', memory: 5e8 }, { name: 'teimoso', label: 'Teimoso', memory: 4e8 }] });
  if (op === 'windows') return Promise.resolve(wins);
  if (op === 'window') { closed.push([a.pid, a.action]); if (a.pid === 901) wins = wins.filter((w) => w.pid !== 901); return Promise.resolve(true); }
  if (!['voices', 'tts', 'gpus', 'status', 'game'].includes(op)) throw new Error(`o teste não deixa: ${op}`);
  return real.call(this, op, a);
};
const asked = []; let yes = 1; dialog.showMessageBox = async (w, o) => { asked.push(o.message); return { response: yes }; };
const sent = [], realFetch = globalThis.fetch;
globalThis.fetch = async (url, o = {}) => {
  url = String(url); if (!url.includes('api.groq.com')) return realFetch(url, o);
  if (url.endsWith('/transcriptions')) return new Response(JSON.stringify({ text: 'que dia é hoje' }));
  sent.push(JSON.parse(o.body).messages); return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'É sábado.' } }] })}\n\ndata: [DONE]\n\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (what, fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) { console.log('ok:', what); return; } await sleep(50); } throw new Error(`Demorou demais: ${what}`); };
const check = (ok, what) => { if (!ok) throw new Error(what); console.log('ok:', what); };
let game = null;
app.whenReady().then(async () => {
  const file = path.join(data, 'config.json');
  fs.writeFileSync(file, JSON.stringify({ language: 'pt', provider: 'groq', ready: { groq: true }, models: { groq: 'openai/gpt-oss-120b' }, voice: 'windows', wakeMode: 'wake', wakeWord: 'jarvis', localSize: 'accurate', season: 'christmas', keys: { groq: safeStorage.encryptString('gsk_teste').toString('base64') } }));
  await wait('janelas', () => BrowserWindow.getAllWindows().length > 1, 20000);
  const find = (f) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(f));
  await wait('indicador', () => find('overlay.html') && find('index.html'));
  const w = find('index.html'), o = find('overlay.html'), errors = []; w.webContents.setAudioMuted(true);
  w.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  const js = (c) => w.webContents.executeJavaScript(c), el = (id) => js(`document.getElementById('${id}').textContent`), click = (id) => js(`document.getElementById('${id}').click()`);
  const shot = async (n) => { await sleep(400); fs.writeFileSync(path.join(data, `${n}.png`), (await w.webContents.capturePage()).toPNG()); };
  const say = (s) => js(`document.getElementById('type').value=${JSON.stringify(s)};document.getElementById('type-form').requestSubmit()`), status = () => el('status'), mic = () => js(`!!mic`);
  const key = () => w.webContents.send('event', { type: 'talk-key' }), calm = () => wait('sossega', () => js(`!['speaking','thinking','transcribing'].includes(state)`), 30000);
  await wait('conversa pronta', () => js(`!document.getElementById('talk').hidden && document.getElementById('status').textContent!==t('s_loading')`), 90000);
  w.setContentSize(1180, 760); w.showInactive();
  await wait('à espera, com o microfone aberto', async () => (await status()) === 'À espera' && await mic(), 20000); await sleep(1500);
  const saved = fs.readFileSync(file, 'utf8'), prio = os.getPriority(process.pid);

  if (part === 'modo') {
  // --- Ligar pela página
  await click('open-gaming'); await wait('a página abre', () => js(`!document.getElementById('gaming').hidden && document.getElementById('talk').hidden`)); await shot('1-desligado');
  await click('game-toggle'); await wait('larga o microfone logo', async () => !await mic(), 3000);
  await wait('mede antes e depois', async () => /gastava/.test(await el('game-gain')), 45000); console.log('  ', await el('game-gain')); await shot('2-ligado');
  const g = await js('game'); check(g.after.memory < g.before.memory - 150 * 1048576, 'libertou mais de 150 MB'); check(g.after.cpu < 10, `processador quase parado: ${g.after.cpu}%`);
  check(os.getPriority(process.pid) > prio, 'a app dá prioridade ao jogo'); check(!o.isVisible(), 'indicador escondido'); check(await js(`document.getElementById('snow').hidden && document.body.classList.contains('in-game')`), 'neve e animações paradas');
  check(fs.readFileSync(file, 'utf8') === saved, 'não gravou nada: se fechar a meio, abre como estava');
  // --- Falar só pelo atalho
  await click('gaming-back'); await wait('diz como falar', async () => (await status()) === 'Modo Gaming' && /Carrega em Ctrl/.test(await el('substatus'))); check(!await mic(), 'voltar à conversa não abre o microfone'); await shot('3-conversa');
  key(); await wait('o atalho abre o microfone', async () => await mic() && await js(`state==='hearing'||document.getElementById('status').textContent!=='Modo Gaming'`), 5000);
  key(); await wait('o atalho outra vez fecha', async () => !await mic() && (await status()) === 'Modo Gaming', 5000);
  key(); await wait('abre de novo', mic, 5000); await wait('e fecha sozinho quando ninguém fala', async () => !await mic(), 30000);
  // --- Escrever, respostas curtas, sem teclas
  await say('Que dia é hoje?'); await wait('responde', () => sent.length === 1); check(JSON.stringify(sent[0]).includes('playing a game right now'), 'pede respostas curtas'); await calm(); check(!await mic(), 'responder não abre o microfone');
  await say('/pc pausa'); await wait('não carrega em teclas durante o jogo', async () => /não uso teclas/.test(await el('log'))); await calm();
  await say('/temporizador 3 segundos'); await wait('temporizador toca na mesma', () => toasts.some((x) => /temporizador/.test(x)), 15000); await calm(); check(!o.isVisible(), 'sem nada por cima do jogo');
  // --- Sair repõe tudo
  await say('Sai do modo gaming'); await wait('sai', async () => !(await js('game.on'))); await calm();
  await wait('volta a ouvir como antes', async () => (await status()) === 'À espera' && await mic(), 15000); check(os.getPriority(process.pid) === prio, 'prioridade reposta'); check(await js(`!document.getElementById('snow').hidden && !document.body.classList.contains('in-game')`), 'neve de volta');
  check(fs.readFileSync(file, 'utf8') === saved, 'definições iguais');
  }
  if (part === 'sozinho') {
  // --- Sozinho, com um jogo
  game = spawn(process.env.ComSpec, ['/c', 'pause'], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true }); // faz de jogo
  front = { pid: game.pid, path: 'D:\\steamapps\\common\\Jogo\\Jogo.exe', full: true };
  await sleep(9000); check(!await js('game.on'), 'desligado de origem: um jogo não o liga');
  await click('open-gaming'); await js(`(()=>{const e=document.getElementById('opt-game-auto');e.click()})()`); await wait('com a opção, liga-se sozinho', () => js(`game.on && game.game==='Jogo'`), 15000); await wait('e diz porquê', async () => /por causa de Jogo/.test(await el('game-state')));
  await wait('acabou de largar', () => js('!!game.after'), 30000); game.kill(); await wait('o jogo fechou: sai sozinho', async () => !await js('game.on'), 10000); front = { full: false };
  // --- Programas pesados
  fakeApps = true; wins = [{ hwnd: 1, pid: 901, process: 'photoshop', path: 'C:\\p\\photoshop.exe' }, { hwnd: 2, pid: 902, process: 'teimoso', path: 'C:\\p\\teimoso.exe' }, { hwnd: 3, pid: 903, process: 'MsMpEng', path: 'C:\\p\\MsMpEng.exe' }];
  await click('game-look'); await wait('mostra os pesados, sem o antivírus', () => js(`document.querySelectorAll('#game-list li').length===2`)); check(await js(`document.getElementById('game-close').disabled`), 'sem escolher nada, não fecha');
  await js(`document.querySelectorAll('#game-list input').forEach(x=>x.click())`); await shot('4-pesados');
  await click('game-close'); await wait('pergunta antes', () => asked.length === 1); await sleep(500); check(!closed.length, 'dizer que não: não fecha nada');
  yes = 0; await click('game-close'); await wait('fecha só o escolhido e diz o que ficou aberto', async () => /Fechei: Photoshop\..*Teimoso/.test(await el('game-result')), 15000); check(closed.length === 2 && closed.every(([p, a]) => a === 'close' && p !== 903), 'da maneira normal, sem forçar');
  w.setContentSize(420, 640); await sleep(300); check(await js(`document.documentElement.scrollWidth<=innerWidth`), 'cabe na janela pequena'); await shot('5-pequena');
  }
  check(!errors.length, `sem erros na janela ${errors.join(' | ')}`); console.log('TUDO OK', part); app.quit();
}).catch(async (e) => { console.log('FALHOU', e.message); game?.kill(); try { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html')); console.log(await w.webContents.executeJavaScript(`[state,micOn,!!mic,gameTalk,JSON.stringify(game),document.getElementById('status').textContent].join(' ')+'\\n'+[...document.querySelectorAll('#log p')].slice(-6).map(p=>p.textContent).join('\\n')`)); } catch {} app.exit(1); });
require('./enter'); require('../src/main.js');
