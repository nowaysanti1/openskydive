'use strict';
// Controla janelas verdadeiras, todas criadas por este teste. Uso: node test/windows.js
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WinHelper } = require('../src/winhelper');
const { createTools } = require('../src/tools');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skyjan-'));
const child = path.join(dir, 'main.js');
fs.writeFileSync(child, `const {app,BrowserWindow}=require('electron');app.setPath('userData',__dirname+'/'+process.argv[2]);app.whenReady().then(()=>{const w=new BrowserWindow({width:360,height:200,title:'Janela de teste'});w.loadURL('data:text/html,<title>Janela de teste</title>');
if(process.argv[2]==='ask'){let n=0;w.on('close',e=>{if(!n++)e.preventDefault()})}if(process.argv[2]==='hang')setTimeout(()=>{for(;;);},1500)})`);
const electron = require('electron');
const real = new WinHelper();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => { if (!ok) throw new Error(what); console.log('ok:', what); };
const started = [];
const launch = (mode) => { const p = spawn(electron, [child, mode], { stdio: 'ignore' }); started.push(p); return p; };
let mine = () => started.map((p) => p.pid);
// O teste só vê as suas janelas: nunca toca nas do utilizador.
const helper = { call: async (op, a) => {
  if (op === 'apps') return apps;
  const r = await real.call(op, a);
  return op === 'windows' ? r.filter((w) => mine().includes(w.pid)) : r;
} };
let apps = [];
const all = () => helper.call('windows');
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; let v; while (!(v = await fn()) && Date.now() < end) await sleep(150); return v; };
(async () => {
  let code = 0;
  const t = createTools({ helper, openExternal() {}, onAction() {} });
  try {
    launch('normal');
    check(await until(async () => (await all()).length === 1), 'janela encontrada');
    t.beginTurn('minimiza'); console.log('   ', (await t.runTool('minimize_app', { name: 'electron' })).text);
    check(await until(async () => (await all())[0].minimized), 'minimizada');
    console.log('   ', (await t.runTool('open_app', { name: 'electron' })).text);
    check(await until(async () => { const w = await all(); return w.length === 1 && !w[0].minimized && w[0].front; }), 'restaurada e à frente, sem abrir outra');
    console.log('   ', (await t.runTool('close_app', { name: 'electron' })).text);
    check((await all()).length === 0, 'fechada');
    launch('ask'); await until(async () => (await all()).length === 1);
    check((await t.runTool('close_app', { name: 'electron' })).code === 'stillopen', 'respeita a app que pergunta antes de fechar');
    check(!(await t.runTool('close_app', { name: 'electron' })).error, 'fecha à segunda');
    launch('hang'); await until(async () => (await all())[0]?.hung, 15000);
    t.beginTurn('fecha o electron');
    check((await t.runTool('close_app', { name: 'electron' })).code === 'hung', 'bloqueada: pergunta primeiro');
    check((await t.runTool('close_app', { name: 'electron' })).code === 'hung', 'a IA não pode confirmar sozinha');
    t.beginTurn('sim'); check(!(await t.runTool('close_app', { name: 'electron' })).error, 'forçada depois do sim');
    check(await until(async () => (await all()).length === 0), 'bloqueada fechada');
    // Bloco de Notas, para abrir minimizado a partir do menu Iniciar.
    const before = new Set((await real.call('windows')).map((w) => w.hwnd));
    apps = await real.call('apps');
    helper.call = async (op, a) => { if (op === 'apps') return apps; const r = await real.call(op, a); return op === 'windows' ? r.filter((w) => !before.has(w.hwnd) && /notepad/i.test(w.process)) : r; };
    console.log('   ', (await t.runTool('open_app', { name: 'bloco de notas', how: 'minimized' })).text);
    const n = await helper.call('windows');
    check(n.length === 1 && n[0].minimized, 'Bloco de Notas aberto minimizado');
    check(!(await t.runTool('close_app', { name: 'bloco de notas' })).error, 'Bloco de Notas fechado');
  } catch (e) { console.log('FALHOU', e.message, 'à frente:', (await real.call('windows')).find((w) => w.front)?.process, JSON.stringify(await helper.call('windows').catch(() => ''))); code = 1; }
  for (const p of started) if (p.exitCode === null) try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  real.stop(); await sleep(500);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  process.exit(code);
})();
