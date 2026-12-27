'use strict';
// A IA e a internet a falhar, na app real: Claude Code verdadeiro contra um serviço simulado em 127.0.0.1, e IA deste PC simulada. Não gasta nada.
// Também muda cada opção das Definições e vê se fica guardada. Uso: electron test/e2e-fail.js <pasta de dados> [pasta com models]
const { app, BrowserWindow, shell, safeStorage, Notification, net } = require('electron');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const data = path.resolve(process.argv[2]), models = process.argv[3];
Object.assign(process.env, { OPENSKYDIVE_DATA: data, OPENSKYDIVE_CHROME: 'off', OLLAMA_MODELS: path.join(data, 'ollama') });
app.commandLine.appendSwitch('use-fake-device-for-media-stream'); app.commandLine.appendSwitch('mute-audio');
fs.mkdirSync(path.join(data, 'ollama', 'manifests', 'registry.ollama.ai', 'library', 'qwen3.5', '2b'), { recursive: true });
if (models && !fs.existsSync(path.join(data, 'models'))) fs.symlinkSync(path.resolve(models), path.join(data, 'models'), 'junction');
shell.openExternal = async () => {}; Notification.prototype.show = () => {};
const T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (what, fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) { log('ok:', what); return v; } await sleep(80); } throw new Error(`Demorou demais: ${what}`); };
const check = (ok, what) => { if (!ok) throw new Error(what); log('ok:', what); };

let mode = 'ok', asked = 0, localAsked = 0; const said = [], held = [];
const cloud = http.createServer(async (q, r) => {
  for await (const _ of q);
  if (!q.url.startsWith('/v1/messages') || q.url.includes('count')) return r.writeHead(404).end('{}');
  asked++;
  if (mode === 'limit') return r.writeHead(429, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"rate_limit_error","message":"limite"}}');
  if (mode === 'stuck') { held.push(r); return; }
  r.writeHead(200, { 'content-type': 'text/event-stream' });
  r.end([{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Resposta da nuvem.' } }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }, { type: 'message_stop' }].map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
});
const local = http.createServer(async (q, r) => {
  let b = ''; for await (const c of q) b += c;
  if (q.url === '/api/chat') { localAsked++; return r.end(`${JSON.stringify({ message: { content: 'Resposta deste PC.' }, done: true })}\n`); }
  r.end(q.url === '/' ? 'ok' : '{"models":[]}');
});

app.whenReady().then(async () => {
  await new Promise((r) => cloud.listen(0, '127.0.0.1', r)); await new Promise((r) => local.listen(0, '127.0.0.1', r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${cloud.address().port}`; process.env.OPENSKYDIVE_OLLAMA = `http://127.0.0.1:${local.address().port}`;
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ language: 'pt', provider: 'claudecode', ready: { claudecode: true }, models: { claudecode: 'default' }, modelLists: { claudecode: ['default', 'haiku'] }, voice: 'auto', wakeMode: 'always', screenImage: true, keys: { claudecode: safeStorage.encryptString('sk-ant-teste').toString('base64') }, skydive: { engine: 'groq', model: 'qwen3.5:2b', offline: false, tested: { 'qwen3.5:2b': { load: 40, reply: 7 } } } }));
  const { WinHelper } = require('../src/winhelper'), real = WinHelper.prototype.call;
  WinHelper.prototype.call = function (op, a) { if (op === 'tts') said.push(a.text); if (op === 'calls') return Promise.resolve(true); return real.call(this, op, a); };
  require('../src/providers/ollama').stop = () => {}; // não mexe no Ollama verdadeiro
  require('./enter'); require('../src/main.js');
  const w = await wait('janela', () => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html')), 20000), errors = [];
  w.webContents.on('console-message', (e) => { if (e.level === 'error') { errors.push(e.message); log('UI:', e.message); } });
  const js = (c) => w.webContents.executeJavaScript(c), text = (id) => js(`document.getElementById('${id}').textContent`), click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const saved = () => JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8')), shot = async (n) => { await sleep(400); fs.writeFileSync(path.join(data, `${n}.png`), (await w.webContents.capturePage()).toPNG()); };
  const lines = () => js(`[...document.querySelectorAll('#log p')].map(p=>[p.className,p.textContent,p.dataset.by||''].join('|')).join('\\n')`);
  const say = (s) => js(`document.getElementById('type').value=${JSON.stringify(s)};document.getElementById('type-form').requestSubmit()`);
  const fresh = async () => { await click('#new-chat'); said.length = 0; await sleep(300); };
  await wait('conversa', () => js(`!document.getElementById('talk').hidden`)); await wait('fala pronta', () => js('loading===null'), 60000);

  await say('conta uma história'); await wait('responde e diz que foi o Claude Code', async () => (await lines()).includes('assistant|Resposta da nuvem.|Claude Code'), 40000);
  mode = 'limit'; await fresh(); await say('conta uma história');
  await wait('no limite explica e sugere a IA deste PC', async () => /bad\|.*limite.*liga essa opção/.test(await lines()), 40000); await wait('e di-lo em voz alta', () => said.some((s) => /Claude Code chegou ao limite/.test(s))); check(localAsked === 0, 'opção desligada: não usa outra IA'); await shot('1-limite');

  await click('#open-setup'); await click('#tab-brain'); await wait('opção disponível', () => js(`!document.getElementById('opt-fallback').disabled && !document.getElementById('opt-fallback').checked`)); await shot('2-opcao');
  await click('#opt-fallback'); await wait('fica guardada', () => saved().fallback === true);
  await click('#tab-perms'); check(/Claude Code.*sem|Claude Code.*não tem efeito/.test(await text('see-hint')), 'avisa que esta IA não vê imagens');
  await click('#tab-voice'); check(/voz do|usa a do Windows/.test(await text('voice-hint')) && /neste PC/.test(await text('hearing-hint')), 'avisa que a voz e a fala são deste PC'); await shot('3-voz');
  await click('#tab-brain'); await click('[name=provider][value=gemini]'); await sleep(300); check(!(await js(`document.getElementById('continue').disabled`)), 'espreitar uma IA por ligar não prende nas Definições');
  await click('#continue'); await wait('volta com a IA que tinha', async () => (await js(`!document.getElementById('talk').hidden`)) && saved().provider === 'claudecode');

  await fresh(); await say('conta outra história'); await wait('continua com a IA deste PC, avisa e mostra', async () => { const l = await lines(); return l.includes('assistant|Resposta deste PC.|IA deste PC') && /note\|Claude Code (chegou ao limite|falhou)/.test(l); }, 40000); await wait('avisa em voz alta', () => said.some((s) => /Respondo com a IA deste PC/.test(s))); await shot('4-reserva');
  const n = asked; await say('e mais uma'); await wait('segunda resposta', async () => (await lines()).split('Resposta deste PC.').length === 3); check(asked === n, 'não insiste enquanto está no limite');

  const isOnline = net.isOnline; net.isOnline = () => false; await fresh(); let t = Date.now();
  await say('conta uma história'); await wait('sem internet: responde este PC', async () => (await lines()).includes('IA deste PC')); log('demorou', Date.now() - t, 'ms');
  await click('#open-setup'); await click('#tab-brain'); await click('#opt-fallback'); await wait('desligada', () => saved().fallback === false); await click('#continue');
  await fresh(); t = Date.now(); await say('que horas são?'); await wait('sem internet e sem IA: horas', async () => /assistant\|.*\d.*\|Sem IA/.test(await lines())); log('demorou', Date.now() - t, 'ms');
  await say('põe um temporizador de 10 minutos'); await sleep(700); await say('guarda uma nota: comprar pão'); await wait('temporizador e nota sem IA nem internet', async () => /Combinado.*Sem IA/.test(await lines()) && /Nota guardada.*Sem IA/.test(await lines()));
  await say('conta uma história'); await wait('o resto explica-se', () => said.some((s) => /Estamos sem internet/.test(s))); await shot('5-sem-internet');
  net.isOnline = isOnline; mode = 'stuck'; await fresh(); t = Date.now(); await say('conta uma história'); await wait('uma IA presa não o deixa a pensar para sempre', async () => /bad\|/.test(await lines()), 60000); log('desistiu ao fim de', Math.round((Date.now() - t) / 1000), 's'); held.forEach((r) => r.destroy());

  const pid = (name) => app.getAppMetrics().find((m) => m.name === `OpenSkydive ${name}`)?.pid; mode = 'ok';
  let old = pid('vad'); process.kill(old); await wait('o detetor de voz volta sozinho', () => pid('vad') && pid('vad') !== old);
  await fresh(); await say('olá outra vez'); await wait('e tudo continua', async () => (await lines()).includes('Resposta da nuvem.'), 40000);

  await click('#open-setup'); // cada opção tem de ficar guardada
  const ids = await js(`[...document.querySelectorAll('#setup select, #setup input')].filter(e=>e.id&&!['key','user-name','user-say','wake-custom','memory-new','opt-startup','call-add','opt-model','known-name','known-agree','god-login','god-name','god-agreed','god-theme','find-setting','guide-wake'].includes(e.id)&&!/^(acc|exp|imp)-/.test(e.id)).map(e=>e.id)`), dead = [];
  for (const id of ids) {
    const before = JSON.stringify(saved());
    const did = await js(`(()=>{const e=document.getElementById('${id}');if(e.disabled)return 'desligada';if(e.type==='checkbox'){e.click();return 1}if(e.tagName==='SELECT'){const o=[...e.options].find(o=>o.value!==e.value);if(!o)return 'só uma escolha';e.value=o.value}else if(e.type==='color')e.value='#123456';else e.value=e.value===e.max?e.min:e.max;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`);
    await sleep(150);
    if (did !== 1) log('  ', id, did); else if (JSON.stringify(saved()) === before) dead.push(id);
  }
  check(!dead.length, `${ids.length} opções mudadas e guardadas ${dead.join(', ')}`);
  check(!errors.length, 'sem erros na interface');
  log('FALHAS OK'); app.quit();
}).catch(async (e) => { log('FALHAS: FALHOU', e.message); const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html')); if (w) { fs.writeFileSync(path.join(data, 'falha.png'), (await w.webContents.capturePage()).toPNG()); log(await w.webContents.executeJavaScript(`document.getElementById('log').innerText`), said); } app.exit(1); });
