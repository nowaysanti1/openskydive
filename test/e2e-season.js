'use strict';
// Tema de Natal na app real, com datas simuladas dentro deste processo (o relógio do PC não muda). IA simulada. Uso: electron test/e2e-season.js <pasta> [modelos]
const { app, BrowserWindow, safeStorage } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const data = path.resolve(process.argv[2]);
process.env.OPENSKYDIVE_DATA = data; process.env.OPENSKYDIVE_CHROME = 'off';
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
fs.mkdirSync(data, { recursive: true });
if (process.argv[3]) fs.cpSync(process.argv[3], path.join(data, 'models'), { recursive: true });
Object.defineProperty(app, 'isPackaged', { value: true }); app.setLoginItemSettings = () => {}; app.getLoginItemSettings = () => ({ openAtLogin: false, launchItems: [] });
const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + shift); } static now() { return RealDate.now() + shift; } };
const goTo = (...a) => { shift = new RealDate(...a).getTime() - RealDate.now(); };
const { WinHelper } = require('../src/winhelper');
let ears = null; const spoken = [], realCall = WinHelper.prototype.call;
WinHelper.prototype.call = function (op, a) {
  if (op === 'tts') spoken.push(a.text);
  if (op !== 'calls') return realCall.call(this, op, a);
  this.start(); ears = this; return Promise.resolve(true);
};
const sent = [], realFetch = globalThis.fetch;
globalThis.fetch = async (url, o = {}) => {
  if (!String(url).includes('api.groq.com')) return realFetch(url, o);
  const b = JSON.parse(o.body); sent.push(b);
  const last = b.messages.at(-1);
  if (last.role === 'user' && /^trata-me por/.test(last.content)) return new Response(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'n', function: { name: 'set_user_name', arguments: JSON.stringify({ name: last.content.split(' ').at(-1) }) } }] } }] })}\n\ndata: [DONE]\n\n`);
  return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Está bem.' } }] })}\n\ndata: [DONE]\n\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (what, fn, ms = 8000) => { const end = RealDate.now() + ms; while (RealDate.now() < end) { if (await fn()) { console.log('ok:', what); return; } await sleep(80); } throw new Error(`Demorou demais: ${what}`); };
const check = (ok, what) => { if (!ok) throw new Error(what); console.log('ok:', what); };

app.whenReady().then(async () => {
  goTo(2026, 10, 30, 23, 0); // 30 de novembro
  const mine = { main: '#33aa77', wave: '#aa66ff', background: '#20104a', size: 'normal', dim: 80, image: true };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ language: 'pt', provider: 'groq', ready: { groq: true }, models: { groq: 'openai/gpt-oss-120b' }, voice: 'windows', wakeMode: 'always', localSize: 'fast', appearance: mine, keys: { groq: safeStorage.encryptString('gsk_teste').toString('base64') } }));
  const { nativeImage } = require('electron');
  const px = Buffer.alloc(320 * 200 * 4); for (let i = 0; i < px.length; i += 4) { px[i] = i % 255; px[i + 1] = 120; px[i + 2] = 200; px[i + 3] = 255; }
  fs.writeFileSync(path.join(data, 'background.jpg'), nativeImage.createFromBitmap(px, { width: 320, height: 200 }).toJPEG(90));
  const picture = fs.readFileSync(path.join(data, 'background.jpg')).toString('base64');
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
  const logText = () => js(`document.getElementById('log').textContent`);
  const say = (s) => js(`document.getElementById('type').value=${JSON.stringify(s)};document.getElementById('type-form').requestSubmit()`);
  const set = (id, v) => js(`(()=>{const e=document.getElementById('${id}');if(e.type==='checkbox')e.checked=${JSON.stringify(v)};else e.value=${JSON.stringify(String(v))};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  await wait('conversa', () => js(`!document.getElementById('talk').hidden && document.getElementById('status').textContent!==t('s_loading')`), 60000);
  w.setContentSize(1180, 760); w.focus();
  const plain = async (when) => { check(await night() === mine.background && /logo\.svg/.test(await logo()) && await js(`document.getElementById('snow').hidden && document.getElementById('party').hidden`), `${when}: aspeto dele`); check(/logo\.svg/.test(await oj(`document.getElementById('logo').getAttribute('src')`)) && await oj(`document.getElementById('lights').hidden`), `${when}: indicador normal`); };
  await plain('30/11');
  goTo(2026, 10, 30, 23, 59, 58);
  await wait('passa a meia-noite para 1/12 com a app aberta', async () => /natal/.test(await logo()), 6000);
  check(await night() === '#0c2a1e' && !await js(`document.getElementById('party').hidden`), 'cores de Natal e botão à vista');
  check(/natal/.test(await oj(`document.getElementById('logo').getAttribute('src')`)) && !await oj(`document.getElementById('lights').hidden`), 'indicador com gorro e luzes');
  check((await js(`document.body.style.backgroundImage`)).includes('data:image/jpeg'), 'a imagem dele continua por baixo');
  check(!spoken.some((s) => /Natal/.test(s)), 'a 1/12 não há saudação');
  // Neve por baixo de tudo e sem apanhar cliques
  await js(`focused = true; fallSnow()`);
  await wait('neva', () => js(`flakes.length > 20 && !document.getElementById('snow').hidden`));
  check(await js(`(()=>{const b=document.getElementById('mic').getBoundingClientRect();return document.elementFromPoint(b.x+b.width/2,b.y+b.height/2).closest('#mic')!==null && getComputedStyle(document.getElementById('snow')).pointerEvents==='none'})()`), 'os cliques passam pela neve');
  await shot('1-natal'); await shot('2-indicador', o);
  // Botão festa/normal
  await js(`document.getElementById('party').click()`); await wait('aspeto normal', async () => await night() === mine.background && await js(`document.getElementById('snow').hidden`));
  check(await js(`document.getElementById('party').getAttribute('aria-pressed')==='false' && !document.getElementById('party').hidden`), 'o botão fica para voltar');
  await shot('3-normal');
  await js(`document.getElementById('party').click()`); await wait('volta à festa', async () => await night() === '#0c2a1e');
  const bell = () => js(`(()=>{const real=outVolume;let n=0;const C=audioContext(),make=C.createOscillator.bind(C);C.createOscillator=()=>{n++;return make()};chime();delete C.createOscillator;return [n,real.gain.value]})()`);
  await js(`audioContext();0`); check((await bell())[0] === 9, 'sininho de Natal na ativação');
  await js(`setVolume(0)`); check((await bell())[1] === 0, 'com o volume a zero não se ouve'); await js(`setVolume(100)`);
  // 24, 25 e 31
  const count = (s) => spoken.filter((x) => x === s).length;
  goTo(2026, 11, 24, 7, 0); await sleep(1500); check(!count('Feliz Natal, Rita!'), 'às 7 da manhã ainda não fala');
  const call = (on) => ears.onEvent({ event: 'audio', list: on ? 'whatsapp|1|1' : '' });
  await js(`sky.pause(15)`); goTo(2026, 11, 24, 7, 5); await sleep(700); goTo(2026, 11, 24, 7, 6);
  await js(`sky.pause(-1)`); goTo(2026, 11, 24, 10, 0); await sleep(1500); check(!count('Feliz Natal, Rita!'), 'em pausa não fala'); await js(`sky.resume()`);
  await wait('24: Feliz Natal', () => count('Feliz Natal, Rita!') === 1); await sleep(3500); check(count('Feliz Natal, Rita!') === 1 && saved().seasonGreeted === '2026-12-24', 'só uma vez por dia');
  goTo(2026, 11, 25, 9, 0); await wait('25: Feliz Natal', () => count('Feliz Natal, Rita!') === 2);
  await wait('sossega', () => js(`!['speaking','thinking'].includes(state)`));
  const n = sent.length; await say('Quantos dias faltam para o Natal?'); await wait('25: é hoje', async () => (await logText()).includes('É hoje!')); 
  goTo(2026, 11, 26, 9, 0); await say('Quantos dias faltam para o Natal?'); await wait('26: 364 dias', async () => (await logText()).includes('Faltam 364 dias')); check(sent.length === n, 'sem gastar pedidos à IA');
  await sleep(1500); await set('opt-season-sounds', false); goTo(2026, 11, 31, 12, 0);
  await wait('31 com os sons desligados: só escreve', async () => (await logText()).includes('Boas entradas, Rita!')); check(!count('Boas entradas, Rita!'), 'e não fala');
  // Mudar de nome: tudo muda logo
  const side = () => js(`document.getElementById('me-name').textContent+'|'+document.getElementById('initials').textContent`);
  await js(`document.getElementById('open-setup').click()`); await set('user-name', 'supermaria');
  await wait('nome nas Definições: barra e iniciais mudam já, com as letras como ela escreveu', async () => await side() === 'supermaria|S');
  await set('user-say', 'Super Maria'); await js(`document.getElementById('try-name').click()`); await wait('diz o nome como soa', () => spoken.includes('Olá, Super Maria!'));
  await js(`document.getElementById('tab-look').click()`); await shot('4-definicoes');
  await js(`document.getElementById('continue').click()`); await sleep(600);
  await say('Olá'); await wait('resposta', () => sent.length > n); const sys = JSON.stringify(sent.at(-1).messages[0]); check(/name is supermaria/.test(sys) && !/name is Rita/.test(sys) && /out of date/.test(sys), 'a IA passa a usar o nome novo na mesma conversa');
  await sleep(1500); await say('trata-me por zezinha'); await wait('nome pela conversa', async () => await side() === 'zezinha|Z');
  check(!(await js(`document.querySelector('#log .greet')?.textContent || ''`)).includes('Rita'), 'a saudação no ecrã também muda');
  // Nunca
  await set('opt-season', 'never'); await wait('Nunca', async () => await night() === mine.background && await js(`document.getElementById('party').hidden`));
  await set('opt-season', 'auto'); await wait('Automático', async () => await night() === '#0c2a1e');
  goTo(2026, 11, 31, 23, 59, 58); await wait('passa para 1/1', async () => /logo\.svg/.test(await logo()), 6000);
  await plain('1/1');
  check(JSON.stringify(saved().appearance) === JSON.stringify(mine) && fs.readFileSync(path.join(data, 'background.jpg')).toString('base64') === picture, 'cores e imagem guardadas estão iguais');
  await shot('5-janeiro');
  goTo(2027, 11, 1, 0, 0, 5); await wait('volta em dezembro de 2027', async () => /natal/.test(await logo()));
  // Escondida: a neve pára
  w.minimize(); await sleep(900); check(await js(`!snowing`), 'minimizada, a neve pára');
  check(!errors.length, `sem erros ${errors.join('; ')}`);
  console.log('TUDO OK'); app.quit();
}).catch((e) => { console.log('FALHOU', e.stack); app.exit(1); });
require('./enter'); require('../src/main.js');
