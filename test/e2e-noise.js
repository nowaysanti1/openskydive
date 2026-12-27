'use strict';
// Cancelamento de ruído na app real, com um microfone falso. Precisa de node test/make-film.js. Uso: electron test/e2e-noise.js <pasta> <modelos> <forte|normal|teste>
const { app, BrowserWindow, safeStorage } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const data = path.resolve(process.argv[2]), part = process.argv[4];
process.env.OPENSKYDIVE_DATA = data; process.env.OPENSKYDIVE_CHROME = 'off';
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-file-for-fake-audio-capture', path.join(__dirname, 'audio', part === 'teste' ? 'voz.wav' : 'filme.wav'));
fs.mkdirSync(data, { recursive: true }); fs.cpSync(process.argv[3], path.join(data, 'models'), { recursive: true });
Object.defineProperty(app, 'isPackaged', { value: true }); app.setLoginItemSettings = () => {}; app.getLoginItemSettings = () => ({ openAtLogin: false, launchItems: [] });
const { WinHelper } = require('../src/winhelper'), realCall = WinHelper.prototype.call;
WinHelper.prototype.call = function (op, a) { if (op === 'calls') { this.start(); return Promise.resolve(true); } return realCall.call(this, op, a); };
const uploads = [], realFetch = globalThis.fetch;
globalThis.fetch = async (url, o = {}) => {
  url = String(url); if (!url.includes('api.groq.com')) return realFetch(url, o);
  if (url.endsWith('/transcriptions')) { const f = [...o.body.values()].find((v) => typeof v === 'object'); uploads.push((f.size - 44) / 32000); return new Response(JSON.stringify({ text: '' })); }
  return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Sim.' } }] })}\n\ndata: [DONE]\n\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (what, fn, ms = 9000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) { console.log('ok:', what); return; } await sleep(80); } throw new Error(`Demorou demais: ${what}`); };
const check = (ok, what) => { if (!ok) throw new Error(what); console.log('ok:', what); };
app.whenReady().then(async () => {
  const cfg = path.join(data, 'config.json'), saved = () => JSON.parse(fs.readFileSync(cfg, 'utf8'));
  fs.writeFileSync(cfg, JSON.stringify({ language: 'pt', provider: 'groq', ready: { groq: true }, models: { groq: 'openai/gpt-oss-120b' }, voice: 'windows', wakeMode: 'always', localSize: 'fast', season: 'never', ...(part === 'forte' ? { noise: 'strong', micVoice: { default: 0.06 } } : {}), keys: { groq: safeStorage.encryptString('gsk_teste').toString('base64') } }));
  await wait('janelas', () => BrowserWindow.getAllWindows().length > 1, 20000);
  const find = (f) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(f)); await wait('indicador', () => find('overlay.html') && find('index.html'));
  const w = find('index.html'), errors = []; w.webContents.setAudioMuted(true); w.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  const js = (c) => w.webContents.executeJavaScript(c), text = (id) => js(`document.getElementById('${id}').textContent`), shown = (id) => js(`document.getElementById('${id}').getClientRects().length>0`), click = (id) => js(`document.getElementById('${id}').click()`);
  const pick = (v) => js(`(()=>{const e=document.getElementById('opt-noise');e.value='${v}';e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  const shot = async (n) => { await sleep(400); fs.writeFileSync(path.join(data, `${n}.png`), (await w.webContents.capturePage()).toPNG()); };
  const settings = () => js(`(()=>{const s=mic.stream.getAudioTracks()[0].getSettings();return [String(s.echoCancellation),s.noiseSuppression,s.autoGainControl,mic.gain.gain.value]})()`);
  await wait('conversa', () => js(`!document.getElementById('talk').hidden && document.getElementById('status').textContent!==t('s_loading')`), 90000); w.setContentSize(1180, 760);
  await wait('microfone aberto', () => js(`!!mic`), 15000);
  if (part !== 'teste') {
    const s = await settings(); console.log('  microfone:', JSON.stringify(s));
    check(part === 'forte' ? s[0] === 'all' && s[1] && !s[2] : s[0] === 'true' && s[1] && s[2], part === 'forte' ? 'tira também o som do PC e não mexe no volume sozinho' : 'o Normal fica como era');
    await sleep(33000); // o filme inteiro, com a frase da pessoa lá pelo meio
    console.log('  frases enviadas (s):', uploads.map((u) => u.toFixed(1)).join(' '));
    if (part === 'forte') check(uploads.length >= 1 && uploads.length <= 3 && uploads.every((u) => u > 1.2 && u < 4), 'só reagiu à frase da pessoa, e soube quando acabou'); else check(uploads.length > 2, 'para comparar: no Normal o filme é ouvido');
  } else {
    await js(`document.getElementById('open-setup').click();document.getElementById('tab-voice').click();document.getElementById('opt-noise').scrollIntoView()`); await wait('larga o microfone nas definições', () => js(`!mic`));
    check(await js(`document.getElementById('opt-noise').value`) === 'normal', 'começa em Normal');
    for (const [v, h] of [['off', 'como o microfone'], ['strong', 'Falta um passo']]) { await pick(v); await wait(`${v}: guarda e explica`, async () => (await text('noise-hint')).includes(h) && saved().noise === v); }
    await click('mic-test'); await wait('aprende o volume', async () => (await text('mic-result')).includes('Já conheço'), 20000);
    check(saved().micVoice.default > 0.005 && (await text('noise-hint')).includes('Tira também o som'), `volume guardado: ${saved().micVoice.default?.toFixed(3)}`);
    check(await shown('mic-before') && await shown('mic-after'), 'dá para ouvir antes e depois'); await js(`document.getElementById('opt-noise').scrollIntoView()`); await shot('ruido');
    const n = await js(`[takes.before.length/16000,takes.after.length/16000]`); check(n.every((x) => x > 3.5 && x <= 5.3), `as duas gravações (${n.map((x) => x.toFixed(1))} s)`);
    await click('mic-before'); await sleep(300); await click('mic-after'); await wait('toca', () => js(`!!playing`));
    await js(`document.getElementById('tab-general').click()`); await wait('ao sair, apaga o som', () => js(`takes===null`));
    check(!fs.readdirSync(data, { recursive: true }).some((f) => /\.(wav|webm|pcm|f32)$/i.test(f)), 'nenhum som em ficheiro');
    await js(`document.getElementById('leave-setup')?.click(); openTalk()`); await wait('volta a ouvir', () => js(`!!mic`), 15000); const s = await settings(); console.log('  microfone:', JSON.stringify(s)); check(s[0] === 'all' && !s[2] && s[3] > 1.2, 'com o volume ajustado à voz');
    await js(`change({language:'en'})`); await sleep(300);
  }
  check(!errors.length, `sem erros ${errors.join('; ')}`); console.log('TUDO OK', part); app.quit();
}).catch((e) => { console.log('FALHOU', part, e.stack); app.exit(1); });
require('./enter'); require('../src/main.js');
