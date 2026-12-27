'use strict';
// Vozes conhecidas na app real, com o modelo verdadeiro e um microfone falso. Precisa de node test/make-film.js. Uso: electron test/e2e-known.js <pasta> <modelos> <aprender|conversa|filme> (aprender primeiro, na mesma pasta)
const { app, BrowserWindow, safeStorage } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const data = path.resolve(process.argv[2]), part = process.argv[4];
process.env.OPENSKYDIVE_DATA = data; process.env.OPENSKYDIVE_CHROME = 'off';
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-file-for-fake-audio-capture', path.join(__dirname, 'audio', `${part}.wav`));
fs.mkdirSync(data, { recursive: true }); if (!fs.existsSync(path.join(data, 'models'))) fs.cpSync(process.argv[3], path.join(data, 'models'), { recursive: true });
Object.defineProperty(app, 'isPackaged', { value: true }); app.setLoginItemSettings = () => {}; app.getLoginItemSettings = () => ({ openAtLogin: false, launchItems: [] });
const { WinHelper } = require('../src/winhelper'), realCall = WinHelper.prototype.call;
WinHelper.prototype.call = function (op, a) { if (op === 'calls') { this.start(); return Promise.resolve(true); } return realCall.call(this, op, a); };
const uploads = [], sent = [], realFetch = globalThis.fetch;
globalThis.fetch = async (url, o = {}) => {
  url = String(url); if (!url.includes('api.groq.com')) return realFetch(url, o);
  if (url.endsWith('/transcriptions')) { const f = [...o.body.values()].find((v) => typeof v === 'object'); uploads.push((f.size - 44) / 32000); return new Response(JSON.stringify({ text: 'Que tempo faz?' })); }
  sent.push(String(o.body)); return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Sim.' } }] })}\n\ndata: [DONE]\n\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (what, fn, ms = 9000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) { console.log('ok:', what); return; } await sleep(80); } throw new Error(`Demorou demais: ${what}`); };
const check = (ok, what) => { if (!ok) throw new Error(what); console.log('ok:', what); };
app.whenReady().then(async () => {
  const cfg = path.join(data, 'config.json'), saved = () => JSON.parse(fs.readFileSync(cfg, 'utf8'));
  if (part === 'aprender') fs.writeFileSync(cfg, JSON.stringify({ language: 'pt', provider: 'groq', ready: { groq: true }, models: { groq: 'openai/gpt-oss-120b' }, voice: 'windows', wakeMode: 'always', localSize: 'fast', season: 'never', keys: { groq: safeStorage.encryptString('gsk_teste').toString('base64') } }));
  const find = (f) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(f)); await wait('janelas', () => find('overlay.html') && find('index.html'), 20000);
  const w = find('index.html'), errors = []; w.webContents.setAudioMuted(true); w.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  const js = (c) => w.webContents.executeJavaScript(c), text = (id) => js(`document.getElementById('${id}').textContent`), shown = (id) => js(`document.getElementById('${id}').getClientRects().length>0`), click = (id) => js(`document.getElementById('${id}').click()`);
  const shot = async (n) => { await sleep(400); fs.writeFileSync(path.join(data, `${n}.png`), (await w.webContents.capturePage()).toPNG()); };
  await wait('conversa', () => js(`!document.getElementById('talk').hidden && document.getElementById('status').textContent!==t('s_loading')`), 90000); w.setContentSize(1180, 900); await wait('microfone aberto', () => js(`!!mic`), 15000);
  if (part === 'aprender') {
    await js(`document.getElementById('open-setup').click();document.getElementById('tab-voice').click();document.getElementById('known').scrollIntoView()`); await wait('larga o microfone nas definições', () => js(`!mic`));
    check(await js(`document.getElementById('known-only').disabled && !document.getElementById('known-only').checked && document.getElementById('known-start').disabled`), 'começa desligado, e sem vozes não se pode ligar');
    await js(`sky.known('only',true)`); check(!saved().knownOnly, 'nem pedindo por fora');
    await js(`document.getElementById('known-name').value='Rita'`); await click('known-agree'); await click('known-start'); await wait('mostra a primeira frase', async () => (await shown('known-read')) && (await text('known-text')).includes('avó')); await shot('ler');
    await wait('aprendeu as oito frases', async () => { const s = await text('known-step'); if (s && s !== global.last) { global.last = s; console.log('  ', s.slice(0, 12), await text('known-result')); } return (await text('known-result')).includes('Já conheço a voz de Rita'); }, 75000);
    check(await js(`document.getElementById('known-list').children.length===1 && !reading`), 'aparece na lista e o microfone foi largado');
    await click('known-only'); await wait('liga', () => saved().knownOnly === true); await sleep(300); await js(`document.getElementById('known').scrollIntoView()`); await shot('vozes');
    const files = fs.readdirSync(data, { recursive: true }).map(String); check(!files.some((f) => /\.(wav|webm|pcm|f32)$/i.test(f)), 'nenhum som em ficheiro');
    const raw = fs.readFileSync(path.join(data, 'voices.dat')); check(!raw.includes('Rita') && !fs.readFileSync(cfg, 'utf8').includes('Rita'), 'a impressão está cifrada e o nome não está nas definições'); check(!uploads.length && !sent.length, 'nada foi para a internet');
  } else {
    check(saved().knownOnly, 'ficou ligado depois de reabrir'); let stranger = false; const end = Date.now() + 33000; while (Date.now() < end) { if ((await text('substatus')) === 'Voz não reconhecida') { if (!stranger) await shot('desconhecida'); stranger = true; } await sleep(200); }
    console.log('  falas enviadas (s):', uploads.map((u) => u.toFixed(1)).join(' ')); if (part === 'conversa') check(stranger, 'avisa: Voz não reconhecida');
    if (part === 'conversa') check(uploads.length >= 2 && uploads.every((u) => u < 4), 'só enviou as falas da pessoa conhecida, também a resposta curta'); else check(uploads.length >= 1 && uploads.length <= 3 && uploads.every((u) => u < 7), 'no filme, só reagiu à frase da pessoa');
  }
  if (part === 'conversa') {
    const n = uploads.length, m = sent.length; await js(`sky.hold('begin')`); await sleep(300); await js(`sky.hold('firm')`); await sleep(2600); await js(`sky.hold('end')`);
    await wait('segurar o botão funciona com qualquer voz', () => uploads.length > n); await wait('e responde', () => sent.length > m); await sleep(1500); const k = sent.length; await js(`sky.text('Olá, tudo bem?')`); await wait('escrever funciona sempre', () => sent.length > k);
    check(!sent.some((x) => x.includes('Rita')), 'o nome da pessoa não vai para a IA');
    await js(`known.people.forEach((p)=>knownDo('remove',p.id))`); await wait('apagar a última voz desliga a opção', () => !saved().knownOnly); check(!fs.readFileSync(path.join(data, 'voices.dat')).toString('latin1').includes('Rita') && await js(`known.people.length===0`), 'voz apagada');
  }
  check(!errors.length, `sem erros ${errors.join('; ')}`); console.log('TUDO OK', part); app.quit();
}).catch((e) => { console.log('FALHOU', part, e.stack); app.exit(1); });
require('./enter'); require('../src/main.js');
