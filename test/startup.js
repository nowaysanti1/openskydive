'use strict';
// Liga e desliga o arranque real com o openskydive.exe e testa a abertura discreta. Uso: node test/startup.js <exe> <dados já configurados>
const { spawn, execFileSync } = require('node:child_process');
const path = require('node:path');
const [, , exe, data] = process.argv;
const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const reg = () => { try { return execFileSync('reg', ['query', RUN, '/v', 'OpenSkydive'], { stdio: 'pipe' }).toString().trim().split('\n').pop().trim(); } catch { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => { if (!ok) throw new Error(what); console.log('ok:', what); };
async function open(port, extra = []) {
  const child = spawn(exe, [`--remote-debugging-port=${port}`, '--mute-audio', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(__dirname, 'audio', 'chamada.wav')}%noloop`, ...extra], { env: { ...process.env, OPENSKYDIVE_DATA: data }, stdio: 'ignore' });
  let page;
  for (let i = 0; i < 150 && !page; i++) { await sleep(100); page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((p) => p.url.includes('index.html'))).catch(() => null); }
  const ws = new WebSocket(page.webSocketDebuggerUrl); let n = 0; const wait = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m.result); };
  await new Promise((r) => { ws.onopen = r; });
  const cdp = (method, params) => new Promise((r) => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
  const close = async () => { const gone = new Promise((r) => child.on('exit', r)); await Promise.race([cdp('Browser.close'), sleep(2000)]); await Promise.race([gone, sleep(5000)]); if (child.exitCode === null) try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} };
  return { js, close, pid: child.pid };
}
(async () => {
  check(reg() === null, 'sem entrada antes do teste');
  let a, code = 0;
  try {
    a = await open(9341); await sleep(1500);
    check(await a.js('sky.startup()') === false, 'desligado por defeito');
    check(await a.js('sky.startup(true)') === true, 'ligado');
    console.log('   ', reg()); check(/openskydive\.exe"?\s+--hidden/i.test(reg()), 'entrada do Windows com --hidden');
    check(await a.js('sky.startup(false)') === false && reg() === null, 'desligado e entrada removida');
    await a.close();
    a = await open(9342, ['--hidden']); await sleep(6000);
    // A janela principal é a única com botão na barra de tarefas (o indicador é "tool window"/sem foco). Um clique nela durante o teste restaura-a.
    const ps = `Add-Type @'
using System; using System.Runtime.InteropServices;
public class W { delegate bool P(IntPtr h, IntPtr l);
[DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
public static string Count(uint pid) { int open = 0, min = 0; EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) { if (IsIconic(h)) min++; else open++; } return true; }, IntPtr.Zero); return min + " " + open; } }
'@
[W]::Count(${a.pid})`;
    const count = execFileSync('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    check(count === '1 1', `janela minimizada e só o indicador à vista (${count})`);
    check(await a.js(`!document.getElementById('talk').hidden && document.getElementById('mic').getAttribute('aria-pressed')`) === 'true', 'já está a ouvir, sem cliques');
    check((await a.js(`document.getElementById('status').textContent`)) === 'À espera', 'à espera da chamada');
  } catch (e) { console.log('FALHOU', e.message); code = 1; }
  await a?.close();
  if (reg()) execFileSync('reg', ['delete', RUN, '/v', 'OpenSkydive', '/f']);
  process.exit(code);
})();
