'use strict';
// Interface nova na app real, a partir de uma configuração da versão 1.7. IA, avisos e janelas do Windows simulados. Uso: electron test/e2e-ui.js <pasta>
const { app, BrowserWindow, shell, safeStorage, dialog, Notification } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const data = path.resolve(process.argv[2]);
process.env.OPENSKYDIVE_DATA = data; process.env.OPENSKYDIVE_CHROME = 'off';
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
fs.mkdirSync(data, { recursive: true });
shell.openExternal = async (u) => { opened.push(u); };
Notification.prototype.show = function () { notes.push(this.body); };
Object.defineProperty(app, 'isPackaged', { value: true }); app.setLoginItemSettings = () => {}; app.getLoginItemSettings = () => ({ openAtLogin: false, launchItems: [] });
const opened = [], notes = [], asked = [], sent = [];
let answer = 1;
dialog.showMessageBox = async (w, o) => { asked.push(o); return { response: answer }; };
dialog.showSaveDialog = async () => ({ filePath: path.join(data, 'exportado.txt') });
// As chamadas são simuladas: avisos iguais aos do ajudante do Windows, sem mexer em nenhuma app.
const { WinHelper } = require('../src/winhelper');
let ears = null; const realCall = WinHelper.prototype.call;
WinHelper.prototype.call = function (op, a) { if (op !== 'calls') return realCall.call(this, op, a); this.start(); ears = this; watching = a.on; return Promise.resolve(true); };
let watching = false; const sound = (list) => ears.onEvent({ event: 'audio', list });
const T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1), ...a);
const realFetch = globalThis.fetch, json = (o) => new Response(JSON.stringify(o));
const sse = (d) => new Response(d.map((delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`).join('') + 'data: [DONE]\n\n');
globalThis.fetch = async (url, o = {}) => {
  url = String(url);
  if (!url.includes('api.groq.com')) return realFetch(url, o);
  if (url.endsWith('/models')) return json({ data: [{ id: 'openai/gpt-oss-120b' }, { id: 'openai/gpt-oss-20b' }] });
  const b = JSON.parse(o.body); sent.push(b);
  const last = b.messages.at(-1);
  if (last.role === 'user' && /pão/.test(last.content)) return sse([{ tool_calls: [{ index: 0, id: 'n', function: { name: 'notes', arguments: '{"action":"add","text":"comprar pão"}' } }] }]);
  if (last.role === 'user' && /example\.com|^sim$/.test(last.content)) return sse([{ tool_calls: [{ index: 0, id: 'o', function: { name: 'open_website', arguments: '{"url":"example.com"}' } }] }]);
  if (last.role === 'tool' && /wants to be asked first/.test(last.content)) return sse([{ content: 'Posso abrir o site?' }]);
  return sse([{ content: last.role === 'tool' ? 'Guardei a nota.' : `Resposta a: ${last.content}` }]);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (what, fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) { log('ok:', what); return v; } await sleep(80); } throw new Error(`Demorou demais: ${what}`); };
const check = (ok, what) => { if (!ok) throw new Error(what); log('ok:', what); };

app.whenReady().then(async () => {
  // Exatamente o que a 1.7 deixa no disco (nome inventado).
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ language: 'pt', provider: 'groq', ready: { groq: true }, models: { groq: 'openai/gpt-oss-120b' }, voice: 'windows', wakeMode: 'always', wakeWord: 'openskydive', wakeCustom: '', wakeLevel: 'normal', appearance: { main: '#ff9147' }, keys: { groq: safeStorage.encryptString('gsk_antiga').toString('base64') } }));
  fs.writeFileSync(path.join(data, 'memory.dat'), safeStorage.encryptString(JSON.stringify({ name: 'Beatriz da Costa', facts: ['vive em Braga'] })));
  const w = await wait('janela', () => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html')), 20000);
  const errors = [];
  w.webContents.setAudioMuted(true);
  w.webContents.on('console-message', (e) => { log('UI:', e.level, e.message); if (e.level === 'error') errors.push(e.message); });
  const js = (c) => w.webContents.executeJavaScript(c);
  const $ = (id, rest) => js(`document.getElementById('${id}').${rest}`);
  const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const shot = async (n) => { await sleep(450); fs.writeFileSync(path.join(data, `${n}.png`), (await w.webContents.capturePage()).toPNG()); };
  const say = (s) => js(`document.getElementById('type').value=${JSON.stringify(s)};document.getElementById('type-form').requestSubmit()`);
  const set = (id, v) => js(`(()=>{const e=document.getElementById('${id}');e.value=${JSON.stringify(String(v))};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  const saved = () => JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8'));
  const logText = () => $('log', 'textContent');
  // Nada sai para fora e cada botão visível tem dica e nome.
  const audit = async (where) => {
    const bad = await js(`(()=>{const out=[];const vis=e=>e.offsetParent&&e.getClientRects().length;for(const b of document.querySelectorAll('button'))if(vis(b)){if(!b.dataset.tip)out.push('sem dica: '+(b.id||b.textContent));else if(!STRINGS.pt[b.dataset.tip])out.push('dica vazia '+b.dataset.tip);if(!b.textContent.trim()&&!b.getAttribute('aria-label'))out.push('sem nome: '+b.id);}
      const W=innerWidth;for(const e of document.querySelectorAll('.app *'))if(vis(e)&&!e.closest('.log,.tabs,svg')){const r=e.getBoundingClientRect();if(r.right>W+1&&r.width)out.push('sai do ecrã: '+(e.id||e.className||e.tagName));}
      for(const m of document.querySelectorAll('.views>main'))if(vis(m)&&m.scrollWidth>m.clientWidth+1)out.push('rola para o lado: '+m.id);return [...new Set(out)]})()`);
    check(!bad.length, `${where}: ${bad.join('; ') || 'botões com dica e nada fora do ecrã'}`);
  };
  await wait('a 1.7 entra logo na conversa, com barra lateral', () => js(`!document.getElementById('talk').hidden && !document.getElementById('side').hidden`));
  w.setContentSize(1180, 760); await sleep(400);
  check(await $('me-name', 'textContent') === 'Beatriz da Costa' && await $('initials', 'textContent') === 'BC', 'nome e iniciais');
  check((await $('who', 'textContent')) === 'Groq', 'IA em uso');

  await say('Olá, planeia um piquenique'); await wait('resposta', async () => (await logText()).includes('Resposta a: Olá'));
  await say('toma nota de comprar pão, se faz favor'); await wait('nota', async () => /Guardei a nota|Nota guardada/.test(await logText()));
  await click('#new-chat'); check(!(await logText()).includes('piquenique'), 'conversa nova limpa o ecrã');
  await say('Fala-me de Évora'); await wait('segunda conversa', async () => (await logText()).includes('Resposta a: Fala'));
  await wait('duas conversas guardadas', () => js(`document.querySelectorAll('#chats li').length===2`));
  check(!fs.readdirSync(path.join(data, 'chats')).some((f) => fs.readFileSync(path.join(data, 'chats', f)).includes('piquenique')), 'conversas cifradas');
  await shot('1-conversa'); await audit('conversa');
  await click('#find-chat'); await set('chat-query', 'piquenique'); await wait('procura', () => js(`document.querySelectorAll('#chats li').length===1`));
  await click('#chats li button'); await wait('reabre', async () => (await logText()).includes('piquenique'));
  await say('e a sobremesa?'); await wait('continua', async () => (await logText()).includes('Resposta a: e a sobremesa'));
  check(JSON.stringify(sent.at(-1).messages).includes('piquenique') && !JSON.stringify(sent.at(-1).messages).includes('Évora'), 'a IA recebe só a conversa reaberta');
  await click('#find-chat'); await wait('procura fechada', () => js(`document.querySelectorAll('#chats li').length===2`));
  answer = 1; await click('#chats li .icon'); await sleep(200); check(await js(`document.querySelectorAll('#chats li').length`) === 2, 'cancelar não apaga');
  answer = 0; await js(`document.querySelectorAll('#chats li')[1].querySelector('.icon').click()`); await wait('apagada com confirmação', () => js(`document.querySelectorAll('#chats li').length===1`));

  // Dicas: rato e teclado
  await js(`document.getElementById('open-setup').dispatchEvent(new PointerEvent('pointerover',{bubbles:true}))`);
  await wait('dica com o rato', async () => !(await $('tip', 'hidden')) && (await $('tip', 'textContent')) === 'Abrir as Definições'); await shot('2-dica');
  await js(`document.body.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}))`); check(await $('tip', 'hidden'), 'a dica desaparece');
  w.webContents.focus(); await $('new-chat', 'focus()');
  w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
  await wait('dica com o teclado', async () => !(await $('tip', 'hidden')) && (await $('tip', 'textContent')) === 'Procurar nas conversas guardadas');
  w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); await wait('Esc esconde a dica', () => $('tip', 'hidden'));

  await click('#side-toggle'); await wait('barra escondida', () => js(`document.getElementById('side').offsetWidth<70`)); await shot('3-tira'); await wait('fica guardada', () => saved().sidebar === false); await audit('tira de ícones');
  await click('#side-toggle');

  // Definições
  await click('#open-setup'); await sleep(300);
  for (const tab of ['general', 'brain', 'voice', 'wake', 'look', 'perms', 'chats']) { await click(`#tab-${tab}`); await shot(`4-${tab}`); await audit(`Definições, ${tab}`); check(await js(`[...document.querySelectorAll('.pane')].filter(p=>p.offsetParent).length`) === 1, 'um separador de cada vez'); }
  await click('#tab-voice'); await wait('vozes do Windows', () => js(`document.getElementById('opt-voice-pt').options.length>1`));
  await set('opt-speed', 1.25); await set('opt-volume', 60); await set('opt-mic-level', 'high');
  await wait('velocidade, volume e sensibilidade guardados', () => { const c = saved(); return c.speed === 1.25 && c.volume === 60 && c.micLevel === 'high'; });
  await click('#try-pt'); await wait('ouve a voz', () => js(`!!player.source`)); check(!(await $('voice-error', 'textContent')), 'voz sem erro');
  const tone = `(()=>{const n=24000,b=new ArrayBuffer(44+n*2),v=new DataView(b),s=(o,x)=>[...x].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));s(0,"RIFF");v.setUint32(4,36+n*2,true);s(8,"WAVEfmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,24000,true);v.setUint32(28,48000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);s(36,"data");v.setUint32(40,n*2,true);for(let i=0;i<n;i++)v.setInt16(44+i*2,Math.sin(i/10)*9000,true);return new Uint8Array(b)})()`;
  const took = await js(`(async()=>{player.stop();const t=performance.now();await player.stretch(${tone},1.6);return performance.now()-t})()`); check(took > 450 && took < 950, `voz da internet mais rápida: 1 s tocado em ${Math.round(took)} ms`);
  await click('#mic-test'); await wait('teste do microfone', async () => /Ouço-te|Não ouvi/.test(await $('mic-result', 'textContent')), 9000); log(await $('mic-result', 'textContent'));
  await $('shortcut-set', 'focus()'); await click('#shortcut-set');
  const key = (code, k, m) => js(`document.getElementById('shortcut-set').dispatchEvent(new KeyboardEvent('keydown',{code:'${code}',key:'${k}',bubbles:true,${m}}))`);
  await key('KeyA', 'a', 'shiftKey:true'); await wait('letra sozinha recusada', async () => (await $('shortcut-result', 'textContent')).startsWith('Usa Ctrl'));
  await click('#shortcut-set'); await key('F9', 'F9', 'ctrlKey:true,altKey:true,shiftKey:true'); await wait('atalho novo', () => saved().shortcut === 'Control+Alt+Shift+F9'); log(await $('shortcut-now', 'textContent'));
  await click('#tab-perms'); await click('[name=perm-open][value=ask]'); await click('[name=perm-media][value=never]'); await wait('permissões guardadas', () => saved().permissions.open === 'ask' && saved().permissions.media === 'never');
  await click('#tab-chats'); await set('memory-new', 'gosto de fado'); await js(`document.getElementById('memory-form').requestSubmit()`); await wait('memória', () => js(`document.getElementById('pane-chats').textContent.includes('fado')`));
  await set('memory-new', 'a minha password é 1234'); await js(`document.getElementById('memory-form').requestSubmit()`); await wait('segredo recusado', () => $('memory-error', 'textContent'));
  await click('#chats-export'); await wait('exportar', () => fs.existsSync(path.join(data, 'exportado.txt'))); check(/Tu: /.test(fs.readFileSync(path.join(data, 'exportado.txt'), 'utf8')), 'ficheiro legível');

  // Permissão de perguntar, a valer na conversa
  await click('#continue'); await say('abre o site example.com'); await wait('pergunta antes de abrir', async () => (await logText()).includes('Posso abrir')); check(!opened.length, 'ainda não abriu');
  await say('sim'); await wait('abre depois do sim', () => opened.length === 1); log(opened[0]);
  await say('conta uma história'); await wait('IA', async () => (await logText()).includes('Resposta a: conta')); check(!sent.at(-1).tools.some((x) => x.function.name === 'media_control') && sent.at(-1).tools.some((x) => x.function.name === 'timer'), 'a IA não vê o que está em “nunca”'); log('tamanho das ferramentas', JSON.stringify(sent.at(-1).tools).length);

  // Chamadas e pausas
  const status = () => $('status', 'textContent'), micOpen = () => js(`!!mic`), over = () => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('overlay.html')).webContents.executeJavaScript(`document.getElementById('label').textContent+'|'+document.getElementById('resume').hidden`);
  await wait('a ouvir', async () => (await micOpen()) && (await status()) === 'Estou a ouvir'); check(watching, 'detetor de chamadas ligado de início');
  sound('s spotify|s chrome<chrome'); await sleep(2500); check(await micOpen(), 'música e vídeos não silenciam');
  sound('m msedgewebview2<whatsapp.root'); await wait('em chamada larga o microfone', async () => !(await micOpen()) && (await status()) === 'Em chamada');
  check((await $('substatus', 'textContent')).startsWith('WhatsApp') && (await over()) === 'Em chamada|false', 'diz que app é, também no indicador'); await shot('8-chamada'); await audit('em chamada');
  await js(`window.tocou=0;(()=>{const a=player.add;player.add=function(x){window.tocou++;return a.call(this,x)}})()`);
  await say('responde por escrito'); await wait('responde por escrito durante a chamada', async () => (await logText()).includes('Resposta a: responde por escrito')); await sleep(600); check(await js(`window.tocou`) === 0, 'sem voz durante a chamada');
  sound(''); await wait('no fim volta a ouvir', async () => (await micOpen()) && (await status()) === 'Estou a ouvir', 6000);
  await say('agora com voz'); await wait('volta a falar', () => js(`window.tocou>0`), 15000);
  sound('s msedgewebview2<whatsapp.root'); await wait('toque', async () => (await status()) === 'Estão a ligar-te', 4000); check(!(await micOpen()) && !(await js(`player.source`)), 'cala-se quando toca');
  await click('#resume'); await wait('ouvir na mesma', micOpen); sound('m whatsapp.root'); await sleep(900); check(await micOpen(), 'vale até ao fim dessa chamada'); sound(''); await sleep(8500);
  await click('#mic'); await wait('microfone desligado', async () => (await status()) === 'Microfone desligado'); sound('m discord'); await sleep(700); sound(''); await sleep(3500); check(!(await micOpen()) && (await status()) === 'Microfone desligado', 'estava desligado e continua desligado');
  await click('#mic'); await wait('ligado', micOpen);
  await click('#pause'); check(!(await $('pause-menu', 'hidden')), 'menu da pausa'); await js(`showTip(document.querySelector('#pause-menu button'),0)`); await sleep(200); check(await js(`(()=>{const a=document.getElementById('tip'),b=document.getElementById('pause-menu');return !a.hidden&&a.getBoundingClientRect().bottom<=b.getBoundingClientRect().top})()`), 'a dica não tapa as opções'); await shot('8-menu'); await audit('menu da pausa'); await click('#pause-menu [data-minutes="15"]');
  await wait('em pausa', async () => !(await micOpen()) && /até às \d/.test(await $('substatus', 'textContent'))); check(Math.abs(saved().pauseUntil - Date.now() - 900000) < 5000, '15 minutos guardados'); await shot('8-pausa');
  { const now = Date.now; Date.now = () => now() + 901000; await wait('a pausa acaba sozinha', micOpen); Date.now = now; }
  await click('#pause'); await click('#pause-menu [data-minutes="-1"]'); await wait('até retomar', async () => (await over()) === 'Em pausa|false' && saved().pauseUntil === -1);
  await BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('overlay.html')).webContents.executeJavaScript(`overlay.resume()`); await wait('retomar no indicador', micOpen); check(saved().pauseUntil === 0, 'pausa apagada');
  await click('#open-setup'); await click('#tab-wake'); await wait('apps', () => js(`document.querySelectorAll('#call-apps input').length===9`)); await click('[data-app=discord]'); await wait('app desligada', () => saved().callApps.discord === false && saved().callApps.whatsapp === true);
  await js(`loadCallApps().then(()=>{candidates=['gravador'];renderCalls()})`); await set('call-add', 'gravador'); await click('#call-add-button'); await wait('app junta', () => saved().callExtra[0] === 'gravador'); await js(`document.getElementById('call-apps').scrollIntoView()`); await shot('8-definicoes'); await audit('silêncio nas Definições');
  await click('#opt-call-quiet'); await wait('desligado', () => saved().callQuiet === false && watching === false); await click('#opt-call-quiet'); await wait('ligado', () => watching); await click('#continue');

  // Plugins
  await click('#open-plugins'); await wait('página de plugins', () => js(`document.querySelectorAll('.card').length===6`)); await shot('5-plugins'); await audit('plugins');
  const test = (id) => click(`[data-plugin="${id}"] .secondary`), res = (id) => js(`document.querySelector('[data-plugin="${id}"] .result').textContent`);
  for (const id of ['spotify', 'weather', 'notes', 'timers', 'reminders', 'youtube']) { await test(id); await wait(`teste de ${id}`, async () => { const r = await res(id); return r && !r.startsWith('A testar'); }, 20000); log(id, await res(id)); }
  await wait('o temporizador toca', () => notes.length, 9000); log(notes[0]);
  check((await js(`document.querySelector('[data-plugin=notes]').textContent`)).includes('comprar pão'), 'nota visível');
  await click('[data-plugin=weather] .switch'); await wait('desliga', () => saved().plugins.weather === false); check(await js(`document.querySelector('[data-plugin=weather] .secondary').disabled`), 'desligado não se testa');
  answer = 1; await set('plugin-name', 'Falso'); await set('plugin-target', `"${process.env.SKY_NODE}" "${path.join(__dirname, 'fake-mcp.js')}"`); await set('plugin-values', 'MINHA=chave-secreta');
  await js(`document.getElementById('plugin-form').requestSubmit()`); await wait('aviso recusado', async () => (await $('plugin-result', 'textContent')).startsWith('Não adicionei'));
  check(asked.at(-1).detail.includes('fake-mcp.js') && asked.at(-1).defaultId === 1 && !saved().mcp.length, 'o aviso mostra o comando e não adiciona nada'); log(asked.at(-1).detail);
  answer = 0; await js(`document.getElementById('plugin-form').requestSubmit()`); await wait('plugin próprio ligado', async () => (await js(`document.querySelectorAll('.card')[6]?.textContent||''`)).includes('get_env'), 15000);
  check(!fs.readFileSync(path.join(data, 'config.json'), 'utf8').includes('chave-secreta'), 'valores cifrados');
  await js(`document.querySelectorAll('.card')[6].scrollIntoView()`); await shot('6-plugin-proprio'); await audit('plugin próprio');
  await click('#plugins-back'); await say('quero outra história'); await wait('IA', async () => (await logText()).includes('Resposta a: quero outra')); const names = sent.at(-1).tools.map((x) => x.function.name); check(names.includes('falso__get_env') && !names.includes('get_weather'), 'a IA vê o plugin próprio e não o desligado');

  // Inglês e janela pequena
  await click('#open-setup'); await click('#tab-general'); await click('[name=language][value=en]'); await wait('inglês', async () => (await $('continue', 'textContent')) === 'Back to the conversation');
  check(await $('open-setup', `getAttribute('aria-label')`) === 'Open Settings', 'nomes dos botões em inglês');
  const min = w.getMinimumSize(); log('mínimo', min.join('x'));
  w.setSize(min[0], min[1]); await sleep(500);
  for (const tab of ['general', 'voice', 'wake', 'look', 'perms', 'chats']) { await click(`#tab-${tab}`); await shot(`7-pequena-${tab}`); await audit(`janela pequena, ${tab}`); }
  await click('#open-plugins'); await shot('7-pequena-plugins'); await audit('janela pequena, plugins');
  await click('#plugins-back'); await shot('7-pequena-conversa'); await audit('janela pequena, conversa');
  await click('#side-toggle'); await shot('7-pequena-barra'); await audit('janela pequena, barra aberta'); await click('#side-veil');
  const c = saved(); check(c.provider === 'groq' && /Beatriz da Costa.*Braga/.test(safeStorage.decryptString(fs.readFileSync(path.join(data, 'memory.dat')))) && c.wakeMode === 'always' && safeStorage.decryptString(Buffer.from(c.keys.groq, 'base64')) === 'gsk_antiga', 'chave e definições antigas intactas');
  check(!errors.length, `sem erros na interface ${errors.join('; ')}`);
  log('UI OK'); app.quit();
}).catch(async (e) => { log('UI FALHOU', e.message); const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html')); if (w) { fs.writeFileSync(path.join(data, 'falha.png'), (await w.webContents.capturePage()).toPNG()); log(await w.webContents.executeJavaScript(`document.getElementById('log').innerText`)); } app.exit(1); });
require('./enter'); require('../src/main.js');
