'use strict';
// Mede a app real com microfone falso, IA simulada e reconhecimento de fala neste PC. Uso: electron test/bench.js <pasta de dados com models/> [pasta do código]
const { app, BrowserWindow, shell, utilityProcess } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const born = Date.now() - performance.now(); // inclui o arranque do próprio Electron
const data = path.resolve(process.argv[2]), code = path.resolve(process.argv[3] || path.join(__dirname, '..'));
process.env.OPENSKYDIVE_DATA = data;
process.env.OPENSKYDIVE_CHROME = 'off';
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-file-for-fake-audio-capture', `${path.join(__dirname, 'audio', 'chamada.wav')}%noloop`);
app.commandLine.appendSwitch('mute-audio');
shell.openExternal = async () => {};
fs.mkdirSync(data, { recursive: true });
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ language: 'auto', provider: 'groq', ready: { groq: true }, models: { groq: 'openai/gpt-oss-120b' }, voice: 'windows', hearing: 'local', wakeWord: 'openskydive', callQuiet: false, saveChats: false }));

const at = {}, mark = (k) => { at[k] ??= Date.now() - born; };
const AI_FIRST = 600, AI_REST = 1500; // demora fingida da IA até à primeira frase e até ao fim
const chunk = (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
globalThis.fetch = async (url) => {
  if (!String(url).includes('api.groq.com')) throw new TypeError('sem internet no teste');
  mark('pedido');
  return new Response(new ReadableStream({ async start(c) {
    const put = (s) => c.enqueue(new TextEncoder().encode(s));
    await sleep(AI_FIRST); put(chunk('Já abri o Bloco de Notas. ')); mark('frase');
    await sleep(AI_REST); put(chunk('São nove e meia da noite.')); put('data: [DONE]\n\n'); c.close();
  } }));
};
// O fim da frase é quando o detetor de voz a entrega; o silêncio que ele espera (cerca de 0,7 s) é igual em todas as versões.
let phrases = 0;
const fork = utilityProcess.fork;
utilityProcess.fork = (file, args, o) => {
  const p = fork.call(utilityProcess, file, args, o);
  p.on('message', (m) => { if (args[0] === 'vad') { if (m.type === 'ready') mark('detetor'); if (m.type === 'end') { phrases++; if (!at.pedido) at.fala = Date.now() - born; } } });
  return p;
};
const memory = () => {
  const list = JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress'], { maxBuffer: 1e8 }));
  const ours = new Set([process.pid]);
  for (let n = 0; n !== ours.size;) { n = ours.size; for (const p of list) if (ours.has(p.ParentProcessId)) ours.add(p.ProcessId); }
  // Memória que é só destes processos (a mesma que o Gestor de Tarefas mostra).
  const out = execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { ${JSON.stringify([...ours]).replace('[', '@(').replace(']', ')')} -contains $_.IDProcess } | ForEach-Object { "$($_.Name)|$($_.WorkingSetPrivate)" }`]).toString().trim().split(/\r?\n/).map((l) => l.split('|')).filter(([n]) => !/conhost/.test(n));
  return { mb: Math.round(out.reduce((s, [, b]) => s + Number(b), 0) / 2 ** 20), parts: out.map(([n, b]) => `${n}=${Math.round(b / 2 ** 20)}`).join(' ') };
};
const until = async (what, fn, ms = 90_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } throw new Error(`Demorou demais: ${what}`); };
app.whenReady().then(async () => {
  const w = await until('janela', () => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html')));
  const js = (c) => w.webContents.executeJavaScript(c);
  await until('visível', () => w.isVisible()); mark('janela');
  await until('conversa', () => js(`!document.getElementById('talk').hidden`)); mark('escrever');
  await until('pronto', () => js(`document.getElementById('status').textContent==='À espera'`)); mark('pronto');
  await until('a falar', () => js(`document.getElementById('status').textContent==='A falar'`)); mark('voz');
  const used = memory();
  await until('repouso', () => js(`document.getElementById('status').textContent==='À espera'`));
  await sleep(4000);
  
  app.getAppMetrics(); await sleep(5000);
  const idleCpu = app.getAppMetrics().reduce((s, m) => s + m.cpu.percentCPUUsage, 0);
  const idle = memory();
  console.log(JSON.stringify({ janela: at.janela, escrever: at.escrever, detetor: at.detetor, pronto: at.pronto, fimDaFala_ate_pedido: at.pedido - at.fala, frase_ate_voz: at.voz - at.frase, fimDaFala_ate_voz: at.voz - at.fala, memoriaEmUso: used.mb, memoriaParado: idle.mb, cpuParado: Math.round(idleCpu * 10) / 10, frases: phrases }));
  console.log(idle.parts);

  app.quit();
}).catch((e) => { console.log('FALHOU', e.message, JSON.stringify(at)); app.exit(1); });
require(path.join(code, 'src', 'main.js'));
