'use strict';
// Corre a app real com microfone falso (ficheiro WAV) e IA simulada. Uso: electron test/e2e.js <pasta de dados>
const { app, BrowserWindow, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const data = path.resolve(process.argv[2]);
process.env.OPENSKYDIVE_DATA = data;
process.env.OPENSKYDIVE_CHROME = 'off'; // não abre sites verdadeiros
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-file-for-fake-audio-capture', `${path.join(__dirname, 'audio', 'chamada.wav')}%noloop`);
shell.openExternal = async (u) => console.log('ABRIRIA', u);

const T0 = Date.now();
const log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1), ...a);
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
// Se o processo ficar parado, diz quanto tempo, quanta CPU gastou e a memória livre: distingue a app do PC.
let beat = Date.now(), cpu = process.cpuUsage();
setInterval(() => { const late = Date.now() - beat - 500, c = process.cpuUsage(cpu); if (late > 1500) log('CONGELADO', late, 'ms; CPU da app', Math.round((c.user + c.system) / 1000), 'ms; livre', Math.round(require('node:os').freemem() / 1e6), 'MB'); beat = Date.now(); cpu = process.cpuUsage(); }, 500).unref();
let round = 0, uploads = 0;
const realFetch = globalThis.fetch;
const sse = (deltas) => new Response(deltas.map((delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`).join('') + 'data: [DONE]\n\n');
globalThis.fetch = async (url, o = {}) => {
  url = String(url);
  if (!url.includes('api.groq.com')) return realFetch(url, o);
  if (new Headers(o.headers).get('authorization') !== 'Bearer gsk_boa') return json({ error: { message: 'Invalid API Key', code: 'invalid_api_key' } }, 401);
  if (url.endsWith('/models')) return json({ data: [{ id: 'openai/gpt-oss-120b' }, { id: 'openai/gpt-oss-20b' }, { id: 'whisper-large-v3' }] });
  if (url.endsWith('/transcriptions')) { uploads++; return json({ text: 'Hey Open Sky Dive, abre o YouTube e procura Mariza no Spotify.' }); }
  const body = JSON.parse(o.body);
  if (!body.stream) return json({ choices: [{ message: { content: 'ok' } }] });
  log('PEDIDO', body.messages.at(-1).role, body.messages.at(-1).content);
  if (/limite/.test(body.messages.at(-1).content)) return new Response('{"error":{"message":"Rate limit reached"}}', { status: 429, headers: { 'retry-after': '45' } });
  if (round++ === 0) return sse([{ tool_calls: [{ index: 0, id: 'a', function: { name: 'open_website', arguments: '{"url":"youtube.com"}' } }, { index: 1, id: 'b', function: { name: 'show_search_results', arguments: '{"query":"Mariza","site":"spotify"}' } }] }]);
  return sse(['Já abri o YouTube ', 'e mostrei a Mariza no Spotify. ', 'Queres mais alguma coisa?'].map((content) => ({ content })));
};
// Arranque simulado: nunca escreve no registo do PC.
let login = false;
Object.defineProperty(app, 'isPackaged', { value: true });
app.setLoginItemSettings = (s) => { login = s.openAtLogin; };
app.getLoginItemSettings = () => ({ openAtLogin: false, launchItems: login ? [{ name: 'OpenSkydive', enabled: true }] : [] });
const { dialog, nativeImage } = require('electron');
fs.mkdirSync(data, { recursive: true });
fs.writeFileSync(path.join(data, 'fundo.png'), nativeImage.createFromBitmap(Buffer.alloc(64 * 64 * 4, 140), { width: 64, height: 64 }).toPNG());
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(data, 'fundo.png')] });

const wait = async (what, fn, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) { log('ok:', what); return v; } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Demorou demais: ${what}`);
};
let w;
const dump = () => w.webContents.executeJavaScript(`[...document.querySelectorAll('#log p')].map(p=>p.className+': '+p.textContent).join('\\n')`);
app.whenReady().then(async () => {
  w = await wait('janela', () => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html')), 15000);
  w.webContents.setAudioMuted(true);
  w.webContents.on('render-process-gone', (e, d) => log('JANELA MORREU', JSON.stringify(d)));
  w.webContents.on('console-message', (e) => log('UI:', e.level, e.message));
  const js = (c) => w.webContents.executeJavaScript(c);
  const shot = async (n) => { await new Promise((r) => setTimeout(r, 600)); fs.writeFileSync(path.join(data, `${n}.png`), (await w.webContents.capturePage()).toPNG()); };
  const status = () => js(`document.getElementById('status').textContent`);
  await wait('configuração visível', () => js(`!document.getElementById('setup').hidden`), 10000);
  const check = (ok, what) => { if (!ok) throw new Error(what); log('ok:', what); };
  const set = (id, v, ev = 'change') => js(`(()=>{const e=document.getElementById('${id}');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('${ev}',{bubbles:true}))})()`);
  check(await js(`document.querySelector('[name=provider]:checked').value`) === 'groq', 'Groq já escolhido e em primeiro');
  const tryKey = (k) => js(`document.getElementById('key').value=${JSON.stringify(k)};document.getElementById('key-form').requestSubmit()`);
  const result = (cls) => () => js(`document.getElementById('result').classList.contains('${cls}') && document.getElementById('result').textContent`);
  await tryKey('xai-abc'); log(await wait('chave de outro serviço', result('bad'), 5000));
  await js(`document.getElementById('key').dispatchEvent(new Event('input'))`);
  await tryKey('gsk_ma'); log(await wait('chave errada', result('bad'), 5000));
  await tryKey('gsk_boa'); log(await wait('chave certa', result('ok'), 5000));
  await shot('1-configuracao');
  check(!fs.readFileSync(path.join(data, 'config.json'), 'utf8').includes('gsk_boa'), 'chave cifrada no disco');
  await js(`document.getElementById('wake-modes').scrollIntoView()`); await shot('2-reconhecimento');
  await js(`document.querySelector('[name=wakeWord][value=custom]').click()`); await new Promise((r) => setTimeout(r, 200));
  await set('wake-custom', 'hey'); check(await js(`document.getElementById('wake-error').textContent`), 'frase curta recusada');
  await set('wake-custom', 'hey batata'); await new Promise((r) => setTimeout(r, 200));
  check((await js(`document.getElementById('wake-hint').textContent`)).includes('hey batata'), 'frase personalizada guardada');
  await js(`document.querySelector('[name=wakeWord][value=openskydive]').click()`);
  await js(`document.querySelectorAll('#themes button')[1].click()`);
  await js(`document.getElementById('pick-image').click()`);
  await wait('imagem de fundo', () => js(`document.body.style.backgroundImage.includes('data:image/jpeg')`), 5000);
  await js(`document.getElementById('themes').scrollIntoView()`); await shot('3-aparencia');
  const startup = () => js(`document.getElementById('opt-startup').checked`);
  check(!await startup(), 'arranque desligado por defeito');
  await js(`document.getElementById('opt-startup').click()`); await new Promise((r) => setTimeout(r, 200));
  check(login && await startup(), 'arranque ligado');
  login = false; // como se fosse desligado no Gestor de Tarefas
  await js(`dispatchEvent(new Event('focus'))`); await new Promise((r) => setTimeout(r, 200));
  check(!await startup(), 'mostra o estado real do Windows');
  await js(`document.getElementById('opt-startup').scrollIntoView({block:'center'})`); await shot('7-arranque');
  for (let i = 0; i < 3; i++) { await js(`document.getElementById('continue').click()`); await new Promise((r) => setTimeout(r, 300)); } // os três passos da primeira abertura
  const seen = [];
  const poll = setInterval(async () => { const s = await status().catch(() => null); if (s && s !== seen.at(-1)) { seen.push(s); log('estado:', s); } }, 60);
  w.minimize();
  const o = await wait('indicador visível com a janela minimizada', () => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('overlay.html') && x.isVisible()), 8000);
  const olabel = () => o.webContents.executeJavaScript(`document.getElementById('label').textContent+'|'+document.getElementById('stop').hidden`);
  await wait('indicador à espera', async () => (await olabel()) === 'À espera|true', 25000);
  fs.writeFileSync(path.join(data, '4-indicador-espera.png'), (await o.webContents.capturePage()).toPNG());
  await wait('indicador a falar, com botão parar', async () => (await olabel()) === 'A falar|false', 40000);
  check(uploads === 1, 'só a frase com a chamada foi para a internet');
  await o.webContents.executeJavaScript(`document.getElementById('stop').click()`);
  await wait('parar funciona', async () => (await olabel()) === 'Estou a ouvir|true', 600); // a fala dura mais de 5 s
  await o.webContents.executeJavaScript(`document.getElementById('open').click()`);
  await wait('indicador abre a janela e esconde-se', () => !w.isMinimized() && !o.isVisible(), 4000);
  await wait('adormece sozinho', async () => (await status()) === 'À espera', 12000);
  await js(`document.getElementById('type').value='testa o limite';document.getElementById('type-form').requestSubmit()`);
  await wait('limite explicado', () => js(`document.getElementById('log').textContent.includes('45 segundos')`), 5000);
  clearInterval(poll);
  await shot('6-conversa');
  log(await dump());
  log('E2E OK'); app.quit();
}).catch(async (e) => { log('E2E FALHOU', e.message, '\n' + await dump().catch(() => '')); app.exit(1); });
require('./enter'); require(process.env.SKY_MAIN || '../src/main.js');
