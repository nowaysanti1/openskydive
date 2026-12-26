'use strict';
// O cursor próprio na app inteira: IA simulada, Chrome verdadeiro com perfil de teste, página local. Nunca usa o rato nem o teclado da pessoa.
// Uso: electron test/e2e-control.js <pasta de dados>
const { app, BrowserWindow, shell, clipboard } = require('electron');
const { spawn, execFileSync } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const data = path.resolve(process.argv[2]);
const dir = path.join(data, 'alvo');
fs.mkdirSync(dir, { recursive: true });
const HTML = (title, body) => `<!doctype html><meta charset=utf-8><title>${title}</title><body style="font:16px Segoe UI;margin:20px;height:3000px">${body}<script>window.log=[];document.addEventListener('click',e=>log.push((e.isTrusted?'':'JS ')+(e.target.closest('[id]')?.id||'?')));addEventListener('keydown',e=>log.push(e.key))</script>`;
fs.writeFileSync(path.join(dir, 'p.html'), HTML('Janela de teste do OpenSkydive', `<button id=entrar>Entrar</button> <button>Cancelar</button> <button id=c2>Cancelar</button><p><textarea id=notas aria-label=Notas rows=3 cols=40></textarea><p><input type=password aria-label=Senha id=senha><p><canvas id=desenho width=640 height=300 style="background:#9cf"></canvas>`));
fs.writeFileSync(path.join(dir, 'main.js'), `const {app,BrowserWindow}=require('electron');app.setPath('userData',__dirname+'/d');app.commandLine.appendSwitch('remote-debugging-port','9378');app.whenReady().then(()=>{const w=new BrowserWindow({show:false,width:760,height:640,x:300,y:160});w.loadFile('p.html').then(()=>w.showInactive())})`);
const child = spawn(process.execPath, [path.join(dir, 'main.js')], { stdio: 'ignore' });
Object.assign(process.env, { OPENSKYDIVE_DATA: data, OPENSKYDIVE_STOP_KEY: '135' }); // F24
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('mute-audio');
shell.openExternal = async (u) => { throw new Error(`não devia abrir ${u}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1), ...a);
const site = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(HTML(`Site ${q.url}`, `<a id=v1 href="/watch?v=um">Primeiro vídeo</a><p><a id=v2 href="/watch?v=dois" target=_blank>Segundo vídeo</a><p><form onsubmit="log.push('enviado');return false"><input id=q placeholder=Pesquisar></form><button id=marca>PAGINA-SO-NOSSA</button> <button id=comprar>Comprar agora</button> <button id=x1>Fechar</button> <button id=x2>Fechar</button> <input type=password id=senha aria-label=Senha><div style="height:1800px"></div><button id=fundo>Lá no fundo</button>`)); });
// Regista tudo o que é pedido ao Windows: os passos com o rato verdadeiro são proibidos aqui.
const { WinHelper } = require('../src/winhelper'), realCall = WinHelper.prototype.call;
const used = [];
WinHelper.prototype.call = function (op, a) {
  const p = realCall.call(this, op, a);
  if (this.script === 'control.ps1') { used.push(op === 'begin' && a.mouse ? 'begin-real' : op === 'front' && a.activate ? 'front-ativa' : op); if (process.env.SKY_TRACE) p.then((d) => log('  <', op, JSON.stringify(d)?.slice(0, 200)), (e) => log('  < ERRO', op, e.message)); }
  return p;
};
const { Browser } = require('../src/browser');
let chrome = null; const openUrl = Browser.prototype.openUrl;
Browser.prototype.openUrl = function (u) { chrome = this; return openUrl.call(this, u); };
const realFetch = globalThis.fetch;
const sse = (deltas) => new Response(deltas.map((delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`).join('') + 'data: [DONE]\n\n');
let images = 0, sent = '', next = null, asked = 0;
globalThis.fetch = async (url, o = {}) => {
  if (!String(url).includes('api.groq.com')) return realFetch(url, o);
  if (String(url).endsWith('/models')) return new Response(JSON.stringify({ data: [{ id: 'openai/gpt-oss-120b' }] }));
  const body = JSON.parse(o.body), last = body.messages.at(-1);
  if (Array.isArray(last.content)) { images++; return new Response(JSON.stringify({ choices: [{ message: { content: '{"x": 500, "y": 600}' } }] })); }
  if (!body.stream) return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
  sent += o.body;
  if (last.role === 'tool') return sse([{ content: `RESULTADO${++asked} ${last.content}` }]);
  return sse([{ tool_calls: [{ index: 0, id: 'a', function: { name: next[0], arguments: JSON.stringify(next[1]) } }] }]);
};
const until = async (what, fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) { log('ok:', what); return v; } await sleep(60); } throw new Error(`Demorou demais: ${what}`); };
const check = (ok, what) => { if (!ok) throw new Error(what); log('ok:', what); };
let w, code = 0, pad = null, guard = null, stolen = 0, reads = 0, front = false, was = '', since = 0, longest = 0;
const windowAt = (f) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(f));
const shot = async (win, n) => fs.writeFileSync(path.join(data, `${n}.png`), (await win.webContents.capturePage()).toPNG());
const pads = () => [...execFileSync('tasklist', ['/FI', 'IMAGENAME eq notepad.exe', '/FO', 'CSV', '/NH']).toString().matchAll(/^"notepad\.exe","(\d+)"/gim)].map((m) => Number(m[1]));
app.whenReady().then(async () => {
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${site.address().port}`;
  let page;
  await until('janela de teste', async () => { page = await realFetch('http://127.0.0.1:9378/json').then((r) => r.json()).then((l) => l.find((x) => x.url.endsWith('p.html'))).catch(() => null); return page; }, 20000);
  const ws = new WebSocket(page.webSocketDebuggerUrl); let n = 0; const wait = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m.result); };
  await new Promise((r) => { ws.onopen = r; });
  const target = (expression) => new Promise((r) => { wait.set(++n, (x) => r(x.result?.value)); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); });
  const web = async (expression) => (await chrome.send('Runtime.evaluate', { expression, returnByValue: true }, await chrome.session())).result.value;
  w = await until('app', () => windowAt('index.html'), 15000);
  w.webContents.on('console-message', (e) => log('UI:', e.level, e.message));
  const js = (c) => w.webContents.executeJavaScript(c);
  let turn = 0;
  // Uma fala da pessoa e a ferramenta que a IA escolheria. Devolve o que a ferramenta respondeu.
  const say = async (t, name, args = {}) => {
    next = [name, args]; const mine = ++turn;
    await js(`document.getElementById('type').value=${JSON.stringify(t)};document.getElementById('type-form').requestSubmit()`);
    const end = Date.now() + 20000; let r;
    while (Date.now() < end && !(r = (await js(`document.getElementById('log').textContent`)).match(new RegExp(`RESULTADO${asked} (.*?)$`, 's')) || asked < mine)) await sleep(50);
    while (asked < mine && Date.now() < end) await sleep(50);
    await sleep(120);
    return (await js(`document.getElementById('log').textContent`)).split(`RESULTADO${mine} `)[1] || 'SEM RESPOSTA';
  };
  await until('configuração', () => js(`!document.getElementById('setup').hidden`));
  await js(`document.querySelector('[name=provider][value=groq]').click();document.getElementById('key').value='gsk_boa';document.getElementById('key-form').requestSubmit()`);
  await until('chave aceite', () => js(`document.getElementById('result').classList.contains('ok')`));
  await js(`document.getElementById('opt-screen-image').scrollIntoView({block:'center'})`); await sleep(250); await shot(w, 'c1-definicoes');
  await js(`document.getElementById('continue').click()`);

  log('--- Chrome próprio');
  const eyes = new WinHelper();
  guard = (async () => { while (guard !== 'fim') { const f = (await eyes.call('windows').catch(() => [])).find((x) => x.front); reads++; const his = !!chrome?.pid && f?.pid === chrome.pid; if (his) { stolen++; since ||= Date.now(); longest = Math.max(longest, Date.now() - since); } else since = 0; if (his !== front) { front = his; log(his ? '!! Chrome à frente' : '!! Chrome já não está à frente', 'antes:', was, 'agora:', f?.process, f?.pid, 'últimos pedidos:', used.slice(-6).join(',')); } if (!his) was = `${f?.process} ${f?.pid}`; await sleep(40); } eyes.stop(); })();
  if (!process.env.SKY_APP) {
  check(/your own Chrome/.test(await say('abre o site no Chrome', 'open_website', { url: `${base}/a`, browser: 'chrome' })), 'abre no Chrome do OpenSkydive');
  await say('clica no segundo vídeo', 'click', { target: 'vídeo', which: 2 }); await until('segundo vídeo abriu numa aba nova', async () => (await web('location.search')) === '?v=dois');
  check(windowAt('cursor.html')?.isVisible(), 'cursor próprio à vista'); await shot(windowAt('cursor.html'), 'c2-cursor');
  await say('clica em Lá no fundo', 'click', { target: 'Lá no fundo' }); check((await web('log.at(-1)')) === 'fundo', 'desce sozinho até ao botão e clica'); await say('sobe a página', 'scroll', { direction: 'up', amount: 'end' });
  await say('clica em Pesquisar', 'click', { target: 'Pesquisar' }); await say('escreve gatos fofos', 'type_text', { text: 'gatos fofos' }); check((await web('q.value')) === 'gatos fofos', 'escreve no site');
  await say('apaga a última palavra', 'press_key', { key: 'delete_last_word' }); check((await web('q.value')).trim() === 'gatos', 'apaga a última palavra');
  await say('carrega em Enter', 'press_key', { key: 'enter' }); check(await web('log.includes("enviado")'), 'Enter pesquisa');
  check(/Not done yet/.test(await say('clica em Comprar agora', 'click', { target: 'Comprar agora' })) && !await web('log.includes("comprar")'), 'comprar: pergunta antes');
  check(/Clicked/.test(await say('sim', 'click', { target: 'Comprar agora' })) && await web('log.includes("comprar")'), 'comprar: só depois do sim');
  check(/2 matches/.test(await say('clica em Fechar', 'click', { target: 'Fechar' })), 'dois iguais: números na página'); fs.writeFileSync(path.join(data, 'c3-numeros.jpg'), Buffer.from(await chrome.shot(), 'base64'));
  await say('dois', 'click', { number: 2 }); check((await web('log.at(-1)')) === 'x2', 'clica no número 2');
  await say('clica em Senha', 'click', { target: 'Senha' }); check(/Refused/.test(await say('escreve gato', 'type_text', { text: 'gato' })) && (await web('senha.value')) === '', 'palavra-passe: recusa');
  check(!(await web('log')).some((x) => x.startsWith('JS ')), 'para o site são cliques normais');
  await say('desce a página', 'scroll', { direction: 'down' }); await sleep(500); check(await web('scrollY') > 200, 'desce a página');
  await say('abre outra aba', 'open_website', { url: `${base}/b` }); check((await web('document.title')) === 'Site /b' && chrome.tabs.length === 3, 'abre outra aba');
  }

  log('--- programa da pessoa');
  const T = { app: 'Janela de teste do OpenSkydive' }; const site1 = sent; check(!/PAGINA-SO-NOSSA/.test(site1), 'o texto do site não segue para a IA');
  const first = await say('clica em Entrar', 'click', { target: 'Entrar', ...T });
  log('   página estava', await target('document.visibilityState'), '| levantou a janela:', used.includes('peek')); check(/Clicked/.test(first), 'clica em Entrar, com a janela por trás de outras');
  { // a ponta do cursor (33, 33 dentro da janela dele) tem de estar dentro do botão clicado
    const b = windowAt('cursor.html').getBounds(), x = b.x + 33, y = b.y + 33;
    const r = await target(`(()=>{const e=document.getElementById('entrar').getBoundingClientRect(),m=(outerWidth-innerWidth)/2,X=screenX+m,Y=screenY+outerHeight-innerHeight-m;return [X+e.left,Y+e.top,X+e.right,Y+e.bottom].map(Math.round).join()})()`);
    const [l, t, R, B] = r.split(',').map(Number);
    check(b.width === 88 && b.height === 88 && x > l && x < R && y > t && y < B, `a ponta do cursor está no botão (${x},${y} em ${r})`);
  }
  await until('o programa recebeu', () => target(`log.some(x=>x.endsWith('entrar'))`)); if (process.env.SKY_APP) throw new Error('fim');
  check(/2 matches/.test(await say('clica em Cancelar', 'click', { target: 'Cancelar', ...T })), 'dois iguais no programa'); await until('números sobre o programa', () => windowAt('numbers.html')?.isVisible()); await say('dois', 'click', { number: 2, ...T }); await until('clicou no 2', () => target(`log.some(x=>x.endsWith('c2'))`));
  await say('clica em Notas', 'click', { target: 'Notas', ...T }); check(/Typed/.test(await say('escreve olá', 'type_text', { text: 'olá, tudo bem?', ...T })) && (await target('notas.value')) === 'olá, tudo bem?', 'escreve sem usar o teclado');
  await say('apaga a última palavra', 'press_key', { key: 'delete_last_word', ...T }); check((await target('notas.value')) === 'olá, tudo ', 'apaga a última palavra');
  await say('clica em Senha', 'click', { target: 'Senha', ...T }); check(/Refused/.test(await say('escreve gato', 'type_text', { text: 'gato', ...T })) && (await target('senha.value')) === '', 'palavra-passe no programa: recusa');
  check(/real mouse/.test(await say('clica com o botão direito em Entrar', 'click', { target: 'Entrar', button: 'right', ...T })), 'botão direito: pede para usar o rato verdadeiro');
  check(/Refused|not done|Not done/i.test(await say('não', 'click', { target: 'Entrar', button: 'right', ...T })), 'com um não, não usa');

  log('--- Bloco de Notas');
  fs.writeFileSync(path.join(dir, 'teste-skydive.txt'), 'linha um'); const before = pads();
  execFileSync('powershell', ['-NoProfile', '-Command', `(New-Object -ComObject WScript.Shell).Run('notepad.exe "${path.join(dir, 'teste-skydive.txt')}"', 4)`]);
  await until('Bloco de Notas aberto sem ficar à frente', () => (pad = pads().find((p) => !before.includes(p)))); await sleep(700);
  const N = { app: 'teste-skydive' };
  check(/Typed/.test(await say('escreve no Bloco de Notas', 'type_text', { text: 'Olá do OpenSkydive\nduas linhas ', ...N })), 'escreve no Bloco de Notas, sem ser preciso clicar');
  await say('apaga a última palavra', 'press_key', { key: 'delete_last_word', ...N });
  const own = clipboard.writeText; let copied = null; clipboard.writeText = (t) => { copied = t; }; // não mexe no que a pessoa tem copiado
  await say('seleciona tudo', 'press_key', { key: 'select_all', ...N }); await say('copia isto', 'press_key', { key: 'copy', ...N }); clipboard.writeText = own;
  check(/^Olá do OpenSkydive\s+duas\s*linha um$/.test(copied || ''), `o texto está lá: ${JSON.stringify(copied)}`);

  log('--- parar');
  await say('escreve', 'type_text', { text: 'x', where: 'openskydive_chrome' });
  await say('clica em Pesquisar', 'click', { target: 'Pesquisar', where: 'openskydive_chrome' });
  const insert = Browser.prototype.insert; Browser.prototype.insert = async function (t) { await sleep(150); return insert.call(this, t); }; // devagar, para dar tempo de parar
  const o = windowAt('overlay.html'), long = { text: 'a'.repeat(2000), where: 'openskydive_chrome' };
  const run = async () => { await web('q.value=""'); next = ['type_text', long]; await js(`document.getElementById('type').value='escreve muitas letras';document.getElementById('type-form').requestSubmit()`); await until('está a escrever', () => web('q.value.length>50')); };
  const halted = async (how) => { await sleep(400); const a = await web('q.value.length'); await sleep(700); check(a < 2000 && a === await web('q.value.length'), `${how} para logo (${a} letras)`); };
  await run(); check(o.isVisible() && await o.webContents.executeJavaScript(`document.getElementById('label').textContent`) === 'A trabalhar', 'indicador: "A trabalhar"'); await shot(o, 'c4-indicador');
  await o.webContents.executeJavaScript(`document.getElementById('stop').click()`); await halted('botão parar');
  await run(); await sleep(1500);
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Namespace H -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte v,byte s,uint f,System.UIntPtr e);'; [H.U]::keybd_event(135,0,0,[UIntPtr]::Zero); [H.U]::keybd_event(135,0,2,[UIntPtr]::Zero)`]);
  await halted('tecla de parar'); check((await js(`document.getElementById('log').textContent`)).includes('Parei: carregaste em Esc'), 'avisa que parou');
  await run(); await js(`document.getElementById('type').value='para';document.getElementById('type-form').requestSubmit()`); await halted('"para"');
  Browser.prototype.insert = insert;

  const bad = used.filter((x) => ['click', 'move', 'type', 'press', 'scroll', 'begin-real', 'front-ativa'].includes(x));
  check(!bad.length, `rato e teclado verdadeiros nunca usados (${used.length} pedidos)`);
  guard = 'fim'; // O Windows às vezes deixa o Chrome passar um instante: o foco tem de voltar logo à janela onde a pessoa estava.
  check(stolen <= 3 && longest < 200, `o Chrome não tira o foco (${stolen} de ${reads} leituras, no máximo ${longest} ms)`);
  check(!/PAGINA-SO-NOSSA/.test(sent), 'nem depois'); check(images === 0, 'nenhuma imagem enviada');
  await shot(w, 'c5-conversa'); log('E2E-CONTROLO OK');
}).catch(async (e) => { code = 1; log('E2E-CONTROLO FALHOU', e.message, '\n' + await w?.webContents.executeJavaScript(`document.getElementById('log').textContent`).catch(() => '')); }).finally(async () => {
  guard = 'fim';
  for (const p of [child.pid, pad]) if (p) try { execFileSync('taskkill', ['/PID', String(p), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  chrome?.close(); await sleep(1800); site.close(); app.quit(); setTimeout(() => app.exit(code), 3000);
});
require('../src/main.js');
