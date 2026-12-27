'use strict';
// Botão de falar, comandos "/", controlo do PC e lembretes na app real. Som, brilho, bloquear, desligar, capturas e avisos são simulados: nada muda no PC.
// Uso: electron test/e2e-talk.js <pasta> <modelos> <botao|indicador|comandos|lembretes> (cada parte pode correr ao mesmo tempo que as outras)
const electron = require('electron');
const { app, BrowserWindow, safeStorage, desktopCapturer, nativeImage, Notification, powerMonitor } = electron;
const fs = require('node:fs'), path = require('node:path');
const data = path.resolve(process.argv[2]);
const part = process.argv[4] || 'botao';
process.env.OPENSKYDIVE_DATA = data; process.env.OPENSKYDIVE_CHROME = 'off';
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
fs.mkdirSync(path.join(data, 'imagens'), { recursive: true });
if (process.argv[3]) fs.cpSync(process.argv[3], path.join(data, 'models'), { recursive: true });
Object.defineProperty(app, 'isPackaged', { value: true }); app.setLoginItemSettings = () => {}; app.getLoginItemSettings = () => ({ openAtLogin: false, launchItems: [] });
app.setPath('pictures', path.join(data, 'imagens'));
desktopCapturer.getSources = async () => [{ display_id: '', thumbnail: nativeImage.createFromBitmap(Buffer.alloc(64 * 64 * 4, 90), { width: 64, height: 64 }) }];
const toasts = []; Notification.isSupported = () => true; Notification.prototype.show = function () { toasts.push(this.body); };
const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + shift); } static now() { return RealDate.now() + shift; } };
const { WinHelper } = require('../src/winhelper');
const SIM = { volume: 30, 'app-volume': 20, brightness: 60, lock: true, power: true, key: true, apps: [{ name: 'Spotify', id: 'x' }], windows: [] };
let ears = null; const pc = [], spoken = [], realCall = WinHelper.prototype.call;
WinHelper.prototype.call = function (op, a) {
  if (op === 'tts') spoken.push(a.text);
  if (op === 'calls') { this.start(); ears = this; return Promise.resolve(true); }
  if (op in SIM) { pc.push([op, a]); return Promise.resolve(SIM[op]); }
  if (!['voices', 'tts', 'gpus', 'status'].includes(op)) throw new Error(`o teste não deixa: ${op}`);
  return realCall.call(this, op, a);
};
const sent = [], uploads = [], realFetch = globalThis.fetch; let heard = 'que dia é hoje';
globalThis.fetch = async (url, o = {}) => {
  url = String(url); if (!url.includes('api.groq.com')) return realFetch(url, o);
  if (url.endsWith('/transcriptions')) { const f = [...o.body.values()].find((v) => typeof v === 'object'); uploads.push((f.size - 44) / 32000); return new Response(JSON.stringify({ text: heard })); }
  const b = JSON.parse(o.body); sent.push(b.messages.at(-1).content);
  return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Esta é uma resposta comprida, para dar tempo de a interromper a meio enquanto ele ainda está a falar contigo.' } }] })}\n\ndata: [DONE]\n\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (what, fn, ms = 8000) => { const end = RealDate.now() + ms; while (RealDate.now() < end) { if (await fn()) { console.log('ok:', what); return; } await sleep(50); } throw new Error(`Demorou demais: ${what}`); };
const check = (ok, what) => { if (!ok) throw new Error(what); console.log('ok:', what); };

app.whenReady().then(async () => {
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ language: 'pt', provider: 'groq', ready: { groq: true }, models: { groq: 'openai/gpt-oss-120b' }, voice: 'windows', wakeMode: 'wake', wakeWord: 'jarvis', localSize: 'fast', season: 'never', keys: { groq: safeStorage.encryptString('gsk_teste').toString('base64') } }));
  await wait('janelas', () => BrowserWindow.getAllWindows().length > 1, 20000);
  const find = (f) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(f));
  await wait('indicador', () => find('overlay.html') && find('index.html'));
  const w = find('index.html'), o = find('overlay.html'), errors = [];
  w.webContents.setAudioMuted(true);
  for (const x of [w, o]) x.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  const js = (c) => w.webContents.executeJavaScript(c), oj = (c) => o.webContents.executeJavaScript(c);
  const shot = async (n, x = w) => { await sleep(400); fs.writeFileSync(path.join(data, `${n}.png`), (await x.webContents.capturePage()).toPNG()); };
  const status = () => js(`document.getElementById('status').textContent`), logText = () => js(`document.getElementById('log').textContent`);
  const box = (x, id) => x.webContents.executeJavaScript(`(()=>{const b=document.getElementById('${id}').getBoundingClientRect(),z=devicePixelRatio;return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}})()`);
  const mouse = (x, type, p) => x.webContents.sendInputEvent({ type, ...p, button: 'left', clickCount: 1 });
  const key = (type, keyCode) => w.webContents.sendInputEvent({ type, keyCode });
  const type = (s) => js(`(()=>{const e=document.getElementById('type');e.focus();e.value=${JSON.stringify(s)};e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  const say = async (s) => { await js(`document.getElementById('type').value=${JSON.stringify(s)};document.getElementById('type-form').requestSubmit()`); };
  const calm = () => wait('sossega', () => js(`!['speaking','thinking','transcribing'].includes(state) && !holding`), 30000);
  const mic = () => js(`!!mic`);
  await wait('conversa pronta', () => js(`!document.getElementById('talk').hidden && document.getElementById('status').textContent!==t('s_loading')`), 90000);
  w.setContentSize(1180, 760); w.focus();
  await wait('à espera da frase de ativação, com o microfone aberto', async () => (await status()) === 'À espera' && await mic(), 20000);
  const at = await box(w, 'mic');

  if (part === 'botao') {
  // --- Clique
  mouse(w, 'mouseDown', at); await sleep(60); mouse(w, 'mouseUp', at);
  await wait('um clique silencia e larga o microfone', async () => !await mic() && !await js(`micOn`)); check(uploads.length === 0, 'e não envia som nenhum');
  await shot('1-silenciado');
  mouse(w, 'mouseDown', at); await sleep(60); mouse(w, 'mouseUp', at); await wait('outro clique volta a ligar', async () => await mic() && await js(`micOn`));
  await sleep(500);
  // --- Segurar com o microfone já ligado: a frase inteira, sem dizer "jarvis"
  mouse(w, 'mouseDown', at); const p0 = RealDate.now(); await wait('mostra que está a ouvir e muda de cor', async () => (await status()) === 'A ouvir-te' && await js(`document.getElementById('mic').classList.contains('held')`), 3000); console.log('  apareceu em', RealDate.now() - p0, 'ms'); await shot('2-segurar'); await sleep(600);
  const pressed = (RealDate.now() - p0) / 1000;
  mouse(w, 'mouseUp', { x: 5, y: 5 }); // larga fora do botão
  await wait('largar fora do botão também responde', () => sent.length === 1); console.log('  premido', pressed.toFixed(2), 's, som enviado', uploads[0].toFixed(2), 's');
  check(uploads[0] >= pressed - 0.1, 'o início da frase não se perde'); check(sent[0].includes('que dia é hoje'), 'sem precisar da frase de ativação');
  // --- Interromper
  await wait('está a falar', () => js(`state==='speaking'`), 15000);
  mouse(w, 'mouseDown', at); await wait('segurar cala-o logo', () => js(`state==='hearing'`), 900); await sleep(700); mouse(w, 'mouseUp', at);
  await wait('e responde ao novo pedido', () => sent.length === 2); await calm();
  // --- Silenciado
  await js(`setMic(false)`); await wait('silenciado', async () => !await mic());
  mouse(w, 'mouseDown', at); const t0 = RealDate.now(); await wait('silenciado e a segurar: o microfone abre', mic); console.log('  abriu em', RealDate.now() - t0, 'ms (microfone falso)');
  await sleep(1200); mouse(w, 'mouseUp', at); await wait('ouve esse pedido', () => sent.length === 3);
  await wait('e volta a ficar silenciado', async () => !await mic() && !await js(`micOn`)); await calm(); check((await status()) === 'Microfone desligado', 'estado certo no fim');
  // --- Teclado e perda de foco
  await js(`document.getElementById('mic').focus()`);
  key('keyDown', 'Space'); await sleep(900); key('keyUp', 'Space'); await wait('segurar a tecla Espaço também fala', () => sent.length === 4); await calm();
  key('keyDown', 'Return'); await sleep(40); key('keyUp', 'Return'); await wait('Enter curto liga o microfone', () => js(`micOn`)); await sleep(400);
  mouse(w, 'mouseDown', at); await sleep(800); await js(`dispatchEvent(new Event('blur'))`); await wait('perder o foco não o deixa preso a ouvir', () => js(`!held`)); mouse(w, 'mouseUp', at);
  await wait('e o que já disseste conta', () => sent.length === 5); await calm(); check(await js(`micOn`), 'sem mudar o microfone');
  }
  if (part === 'indicador') {
  // --- Chamada
  ears.onEvent({ event: 'audio', list: 'm whatsapp.root' }); await wait('chamada: larga o microfone', async () => !await mic());
  const said = spoken.length; mouse(w, 'mouseDown', at); await sleep(1300); mouse(w, 'mouseUp', at); await wait('em chamada, segurar vale para essa frase', () => sent.length === 1);
  await wait('volta ao silêncio', async () => !await mic()); await calm(); check(spoken.length === said, 'e responde só por escrito');
  ears.onEvent({ event: 'audio', list: '' }); await wait('fim da chamada: volta a ouvir', mic, 15000);

  // --- Indicador flutuante
  w.minimize(); await wait('indicador à vista', () => o.isVisible()); const op = await box(o, 'talk');
  const front = BrowserWindow.getFocusedWindow();
  mouse(o, 'mouseDown', op); await sleep(1300); check(await oj(`document.body.dataset.state`) === 'hearing', 'indicador mostra que ouve'); await shot('3-indicador', o); mouse(o, 'mouseUp', op);
  await wait('segurar no indicador fala', () => sent.length === 2); check(BrowserWindow.getFocusedWindow() === front && !o.isFocused(), 'sem roubar o foco'); await calm();
  mouse(o, 'mouseDown', op); await sleep(50); mouse(o, 'mouseUp', op); await wait('clicar no indicador silencia', async () => !await js(`micOn`)); await sleep(400);
  check(o.isVisible() && await oj(`document.getElementById('label').textContent`) === 'Microfone desligado', 'e ele continua à vista para voltar a ligar');
  mouse(o, 'mouseDown', op); await sleep(50); mouse(o, 'mouseUp', op); await wait('outro clique liga', () => js(`micOn`));
  await oj(`document.getElementById('open').click()`); await wait('o botão da janela abre a janela', () => !w.isMinimized()); w.focus(); await sleep(500);

  }
  if (part === 'comandos') {
  // --- Comandos
  const n = sent.length;
  await type('/'); check(await js(`!document.getElementById('slash').hidden && document.querySelectorAll('#slash li').length`) >= 14, 'a barra abre a lista'); await shot('4-comandos');
  await type('/lem'); check(await js(`document.querySelector('#slash li b').textContent`) === '/lembrete', 'filtra enquanto escreves');
  await js(`document.getElementById('type').focus()`); key('keyDown', 'Tab'); key('keyUp', 'Tab'); await wait('Tab escolhe e mostra exemplos', () => js(`document.getElementById('type').value==='/lembrete ' && document.querySelectorAll('#slash li').length>1`)); await shot('5-exemplos');
  key('keyDown', 'Escape'); key('keyUp', 'Escape'); await wait('Esc fecha', () => js(`document.getElementById('slash').hidden`));
  await type('/'); key('keyDown', 'Down'); key('keyUp', 'Down'); await wait('setas mudam a escolha', () => js(`document.querySelectorAll('#slash li')[1].getAttribute('aria-selected')==='true'`));
  await type('/pc volume 30'); key('keyDown', 'Return'); w.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); key('keyUp', 'Return');
  await wait('/pc volume 30', () => pc.some(([op, a]) => op === 'volume' && a.level === 30)); await wait('diz o resultado', async () => (await logText()).includes('30 por cento')); await calm();
  await say('/pc brilho 60'); await wait('/pc brilho', () => pc.some(([op]) => op === 'brightness')); await calm();
  await say('/pc bloquear'); await wait('/pc bloquear', () => pc.some(([op]) => op === 'lock')); await calm();
  await say('/pc captura'); await wait('captura guardada', () => fs.existsSync(path.join(data, 'imagens', 'OpenSkydive')) && fs.readdirSync(path.join(data, 'imagens', 'OpenSkydive')).length === 1); await calm();
  const power = () => pc.filter(([op]) => op === 'power').length;
  await say('/pc desligar'); await wait('pergunta antes de desligar', async () => (await logText()).includes('Queres mesmo desligar')); await calm(); await say('não'); await wait('não é não', () => sent.length === n + 1); await calm(); await sleep(300); check(!power(), 'nada desligado');
  await say('/pc desligar'); await sleep(300); await calm(); await say('sim'); await wait('com sim, começa a contar e dá botão para desistir', () => js(`!document.getElementById('power-stop').hidden`)); await shot('6-desligar');
  await js(`document.getElementById('power-stop').click()`); await wait('o botão cancela', async () => (await logText()).includes('O PC fica ligado')); await sleep(10_500); check(!power(), 'passados 10 segundos, nada desligado'); await calm();
  await say('/pc reiniciar'); await sleep(300); await calm(); await say('sim'); await wait('sem desistir, só ao fim da contagem', () => power() === 1, 13000); check(pc.find(([op]) => op === 'power')[1].action === 'restart', 'e a ação certa'); await calm();
  await say('/tenpo'); await wait('engano: sugere', async () => (await logText()).includes('Querias dizer /tempo'));
  await say('/definicoes'); await wait('/definicoes abre as Definições', () => js(`!document.getElementById('setup').hidden`)); await js(`document.getElementById('continue').click()`); await wait('volta', () => js(`!document.getElementById('talk').hidden`)); await sleep(1500);
  check(sent.length === n + 1, 'nenhum comando gastou pedidos à IA');

  }
  if (part === 'estado') { // mede este PC a sério: só lê
    const n = sent.length;
    await say('Porque é que o PC está lento?'); await wait('mede e mostra os números', async () => /Medi o PC: CPU \d+% · RAM \d+%/.test(await logText()), 14000);
    await wait('explica em palavras', async () => /Encontrei isto|nada está sobrecarregado/.test(await logText())); await wait('e diz em voz alta', () => spoken.some((x) => /processador|memória/.test(x))); await calm(); await shot('9-estado');
    await say('/estado memória'); await wait('/estado memória', async () => /A memória está a \d+%/.test(await logText()), 12000); await calm(); await say('/estado disco'); await wait('/estado disco', async () => /livres no disco/.test(await logText()), 12000); await calm();
    check(sent.length === n, 'não gastou a IA nem lhe mandou os nomes dos programas'); check(!pc.length, 'não mexeu em nada');
  }
  if (part === 'lembretes') {
  // --- Lembretes
  await say('/lembrete amanhã às 9 estudar'); await wait('lembrete marcado, com dia e hora', async () => (await logText()).includes('amanhã às 09:00: estudar')); await calm();
  await say('/lembrete todos os dias às 8 beber água'); await wait('lembrete repetido', async () => (await logText()).includes('todos os dias às 08:00')); await calm();
  check(!fs.readFileSync(path.join(data, fs.readdirSync(data).find((f) => /^reminders/.test(f)))).includes('estudar'), 'cifrados no disco');
  shift += 2 * 86_400_000; powerMonitor.emit('resume'); // o PC esteve suspenso dois dias
  await wait('avisa do que passou', () => toasts.some((x) => /Passou um lembrete.*estudar/.test(x))); await wait('e do repetido', () => toasts.some((x) => /água/.test(x))); await sleep(2500);
  check(toasts.filter((x) => /estudar/.test(x)).length === 1, 'uma vez só'); await calm(); await calm();
  const soon = new Date(Date.now() + 65_000); shift += 60_000 - (Date.now() % 60_000) - 4000; // quatro segundos antes do minuto certo
  const next = new Date(Date.now() + 6000), hm = `${String(next.getHours()).padStart(2, '0')}:${String(next.getMinutes()).padStart(2, '0')}`;
  await say(`/alarme às ${hm}`); await wait('alarme toca à hora certa', () => js(`!document.getElementById('ring-stop').hidden && !!ring`), 12000); await shot('7-alarme');
  await js(`document.getElementById('ring-stop').click()`); check(await js(`ring===null && document.getElementById('ring-stop').hidden`), 'e o botão cala-o'); await sleep(500); await calm();
  void soon;
  await say('/lembrete apagar água'); await wait('apagar pergunta', async () => (await logText()).includes('Apago este lembrete')); await calm(); await say('sim'); await wait('e apaga', async () => (await logText()).includes('Lembrete apagado'));  await calm();
  }
  if (part === 'comandos') {
  // --- Plugin e ajuda
  await js(`sky.togglePlugin ? sky.togglePlugin('reminders', false) : sky.pluginToggle('reminders', false)`); await say('/lembrete amanhã às 9 x'); await wait('plugin desligado: diz como ligar', async () => (await logText()).includes('Liga-o em /plugins'));
  await say('/ajuda'); await wait('/ajuda abre a página', () => js(`!document.getElementById('help').hidden && document.querySelectorAll('.topic').length>=18`)); await shot('8-ajuda');
  await js(`document.querySelector('.try button').click()`); await wait('carregar num exemplo põe-no na caixa', () => js(`!document.getElementById('talk').hidden && document.getElementById('type').value==='/pc volume 30'`)); await js(`document.getElementById('type').value=''`);
  w.setContentSize(420, 640); await type('/'); await sleep(300); check(await js(`(()=>{const b=document.getElementById('slash').getBoundingClientRect();return b.top>=0&&b.left>=0&&b.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth})()`), 'lista cabe na janela pequena'); await shot('9-pequena');
  }
  check(!errors.length, `sem erros na janela ${errors.join(' | ')}`);
  console.log('TUDO OK', part); app.quit();
}).catch(async (e) => { console.log('FALHOU', part, e.message); try { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html')); console.log(await w.webContents.executeJavaScript(`[state,micOn,!!mic,holding,held,document.getElementById('status').textContent,JSON.stringify(quiet)].join(' ')+'\\n'+[...document.querySelectorAll('#log p')].slice(-8).map(p=>p.textContent).join('\\n')`), sent.length, uploads); } catch {} app.exit(1); });
require('./enter'); require('../src/main.js');
