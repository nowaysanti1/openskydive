'use strict';
// Mexe no rato e no teclado verdadeiros, só dentro de uma janela criada por este teste. Uso: node test/control-real.js
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WinHelper } = require('../src/winhelper');
const { createTools } = require('../src/tools');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skyrato-'));
const page = `<!doctype html><meta charset=utf-8><title>Janela de teste do OpenSkydive</title><body style="font:16px Segoe UI;margin:20px;height:4000px">
<button id=entrar>Entrar</button> <button id=enviar>Enviar mensagem</button> <button>Cancelar</button> <button id=c2>Cancelar</button><p>
<a href="https://exemplo.test/watch?v=um">Primeiro vídeo de teste</a><p><a id=v2 href="https://exemplo.test/watch?v=dois">Segundo vídeo de teste</a><p>
<label>Notas <textarea id=notas rows=4 cols=40></textarea></label><p><label>Palavra-passe <input id=pass type=password></label><p><label>Número do cartão <input id=card></label>
<script>window.log=[];document.addEventListener('click',e=>{if(e.target.closest('a'))e.preventDefault();log.push((e.isTrusted?'':'FALSO ')+(e.target.id||e.target.textContent))});document.addEventListener('contextmenu',e=>{e.preventDefault();log.push('direito')});document.addEventListener('dblclick',e=>log.push('duplo'))</script>`;
fs.writeFileSync(path.join(dir, 'p.html'), page);
fs.writeFileSync(path.join(dir, 'main.js'), `const {app,BrowserWindow}=require('electron');app.setPath('userData',__dirname+'/d');app.commandLine.appendSwitch('remote-debugging-port','9377');app.whenReady().then(()=>new BrowserWindow({width:760,height:620,x:300,y:160}).loadFile('p.html'))`);
const child = spawn(require('electron'), [path.join(dir, 'main.js')], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let stoppedBy = null;
const events = (m) => { if (m.event === 'stopped') { stoppedBy = m.why; console.log('    parado:', JSON.stringify(m)); tools.cancel(); } };
const helper = new WinHelper('control.ps1', events);
if (process.env.SKY_SRC) helper.script = path.relative(path.join(__dirname, '..', 'src'), path.join(process.env.SKY_SRC, 'control.ps1')); // os ficheiros do .exe
let numbers = null, on = false;
const tools = createTools({ helper: {}, onAction() {}, controlDeps: { helper, only: child.pid, ui: { cursor: async () => {}, mouse: () => null, numbers: (d) => { numbers = d; }, controlling: (v) => { on = v; }, avoid() {} } } });
const check = (ok, what) => { if (!ok) throw new Error(what); console.log('ok:', what); };
// Aqui os programas recusam tudo o resto, e a pessoa diz que sim a usar o rato verdadeiro.
const direct = helper.call.bind(helper);
helper.call = (op, args) => (['invoke', 'write', 'scroll-ui'].includes(op) ? Promise.resolve('unsupported') : op === 'edit' ? Promise.resolve(['unsupported']) : direct(op, args));
const say = async (text, name, input = {}, end = true) => { tools.beginTurn(text); let r = await tools.runTool(name, input); if (r.code === 'confirmreal') { tools.beginTurn('sim'); r = await tools.runTool(name, input); } if (end) tools.endTurn(); return r.code || r.text; };
// "Outra pessoa": um processo à parte mexe no rato ou carrega em Esc.
const person = spawn('powershell', ['-NoProfile', '-Command', `Add-Type -Namespace H -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(uint f,int x,int y,uint d,System.UIntPtr e);[DllImport("user32.dll")] public static extern void keybd_event(byte v,byte s,uint f,System.UIntPtr e);[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int v);'; 'pronto'; while ($null -ne ($l = [Console]::In.ReadLine())) { if ($l -eq 'toque') { [H.U]::keybd_event(27,0,0,[UIntPtr]::Zero); [H.U]::keybd_event(27,0,2,[UIntPtr]::Zero); 'toque curto' } elseif ($l -eq 'esc') { [H.U]::keybd_event(27,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 40; $d = [H.U]::GetAsyncKeyState(27) -lt 0; Start-Sleep -Milliseconds 40; [H.U]::keybd_event(27,0,2,[UIntPtr]::Zero); "esc recebido: $d" } else { [H.U]::mouse_event(1,60,40,0,[UIntPtr]::Zero); 'rato' } }`], { stdio: ['pipe', 'pipe', 'inherit'] });
let heard = ''; person.stdout.on('data', (d) => { heard += d; });
const human = async (what) => { heard = ''; person.stdin.write(`${what}\n`); for (let i = 0; i < 100 && !heard.includes('\n'); i++) await sleep(20); return heard.trim(); };
(async () => {
  let code = 0, js;
  try {
    let target;
    for (let i = 0; i < 80 && !target; i++) { await sleep(150); target = await fetch('http://127.0.0.1:9377/json').then((r) => r.json()).then((l) => l.find((x) => x.url.endsWith('p.html'))).catch(() => null); }
    const ws = new WebSocket(target.webSocketDebuggerUrl); let n = 0; const wait = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m.result); };
    await new Promise((r) => { ws.onopen = r; });
    js = (expression) => new Promise((r) => { wait.set(++n, (x) => r(x.result?.value)); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); });
    for (let i = 0; i < 100 && !heard.includes('pronto'); i++) await sleep(50);
    // SKY_ESC=15: só o Esc, muitas vezes.
    if (process.env.SKY_ESC) {
      let bad = 0; const N = Number(process.env.SKY_ESC);
      for (let k = 0; k < N; k++) {
        await js('notas.value=""'); await say('clica em Notas', 'click', { target: 'Notas' }); stoppedBy = null;
        const typing = say('escreve um texto', 'type_text', { text: 'a'.repeat(300) }); await sleep(300 + 60 * (k % 5));
        const got = await human(process.env.SKY_TAP ? 'toque' : 'esc'); const r = await typing;
        if (r !== 'stopped' || stoppedBy !== 'esc') { bad++; console.log('   ', k, r, stoppedBy, got, await js('notas.value.length')); }
      }
      check(!bad, `Esc parou ${N - bad} de ${N}`); throw new Error('fim');
    }
    const last = () => js('log.at(-1)');
    { const w = await helper.call('front', { own: [], only: child.pid }), got = []; for (const way of [0, 1, 2]) got.push(await helper.call('wake', { hwnd: w.hwnd, way })); check(got.every((g) => /:[1-9]/.test(g)), `pedir a página diretamente (${got})`); }
    const t0 = Date.now();
    console.log('   ', await say('clica em Entrar', 'click', { target: 'Entrar' }), `${Date.now() - t0} ms`); check(await last() === 'entrar', 'clica em Entrar, com o rato verdadeiro');
    await say('clica no segundo vídeo', 'click', { target: 'vídeo', which: 2 }); check(await last() === 'v2', 'clica no segundo vídeo');
    check(await say('clica em Enviar mensagem', 'click', { target: 'Enviar mensagem' }) === 'confirmclick' && await last() === 'v2', 'enviar: pergunta antes');
    await say('sim', 'click', { target: 'Enviar mensagem' }); check(await last() === 'enviar', 'enviar: só depois do sim');
    check(await say('clica em Cancelar', 'click', { target: 'Cancelar' }) === 'pick' && numbers.items.length === 2, 'dois iguais: mostra números');
    await say('dois', 'click', { number: 2 }); check(await last() === 'c2' && numbers === null, 'clica no número 2');
    await say('clica com o botão direito', 'click', { button: 'right' }); check(await last() === 'direito', 'botão direito');
    await say('clica em Notas', 'click', { target: 'Notas' });
    console.log('   ', await say('escreve: olá, tudo bem?', 'type_text', { text: 'olá, tudo bem? ção €\nlinha dois' }));
    check(await js('notas.value') === 'olá, tudo bem? ção €\nlinha dois', 'escreve com acentos e muda de linha');
    await say('apaga a última palavra', 'press_key', { key: 'delete_last_word' }); check((await js('notas.value')).endsWith('linha '), 'apaga a última palavra');
    await say('seleciona tudo', 'press_key', { key: 'select_all' }); check(await js('notas.selectionEnd-notas.selectionStart') > 15, 'seleciona tudo');
    stoppedBy = null; check(await say('carrega em Esc', 'press_key', { key: 'escape' }, false) === 'Pressed escape', 'carrega em Esc'); await sleep(150); check(!stoppedBy && on, 'o Esc pedido por voz não para a app'); tools.endTurn();
    await say('clica em palavra-passe', 'click', { target: 'Palavra-passe' });
    check(await say('escreve gato', 'type_text', { text: 'gato' }) === 'secret' && await js('pass.value') === '', 'palavra-passe: recusa');
    await say('clica em número do cartão', 'click', { target: 'Número do cartão' });
    check(await say('escreve 1234', 'type_text', { text: '1234' }) === 'secret' && await js('card.value') === '', 'cartão: recusa');
    await say('desce a página', 'scroll', { direction: 'down' }); await sleep(500); const y = await js('scrollY'); check(y > 200, `desce a página (${Math.round(y)} px)`);
    await say('sobe até ao início', 'scroll', { direction: 'up', amount: 'end' }); await sleep(600); check(await js('scrollY') === 0, 'sobe até ao início');
    const x0 = (await helper.call('begin'), await say('mais para a esquerda', 'move_mouse', { direction: 'left' })); check(x0 === 'Moved', 'move o rato um pouco');
    for (const what of ['mouse', 'esc']) {
      await js('notas.value=""'); await say('clica em Notas', 'click', { target: 'Notas' }); stoppedBy = null;
      const typing = say('escreve um texto comprido', 'type_text', { text: 'a'.repeat(2000) }); await sleep(300); check(on, 'indicador ligado enquanto controla');
      const got = await human(what); const r = await typing; if (r !== 'stopped') console.log('    ', got); await sleep(300); const a = await js('notas.value.length'); await sleep(500);
      check(r === 'stopped' && stoppedBy === what && !on && a < 2000 && a === await js('notas.value.length'), `${what === 'esc' ? 'Esc' : 'mexer no rato'} para logo (${a} de 2000 letras)`);
    }
    await js('notas.value=""'); await say('clica em Notas', 'click', { target: 'Notas' });
    const typing = say('escreve muito', 'type_text', { text: 'b'.repeat(2000) }); await sleep(900); const t1 = Date.now(); tools.cancel(); const r = await typing; await sleep(200);
    const a = await js('notas.value.length'); await sleep(400); check(r === 'stopped' && a < 2000 && a === await js('notas.value.length'), `"para" larga logo (${a} letras, ${Date.now() - t1 - 600} ms)`);
    await say('clica em Entrar', 'click', { target: 'Entrar' }); check(await last() === 'entrar', 'volta a funcionar depois de parar');
    check(!(await js('log')).some((x) => x.startsWith('FALSO')), 'todos os cliques foram do rato');
  } catch (e) { console.log('FALHOU', e.message, 'parado por:', stoppedBy, js ? JSON.stringify(await js('({log,notas:notas.value.slice(0,40),y:scrollY})')) : ''); code = 1; }
  helper.stop(); person.kill();
  try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  await sleep(400); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  process.exit(code);
})();
