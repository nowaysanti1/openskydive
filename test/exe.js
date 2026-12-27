'use strict';
// Testa o openskydive.exe final. Uso: node test/exe.js <exe> <pasta de dados>
// Com a pasta vazia, a app descarrega primeiro os modelos de fala (~330 MB): o tempo de espera conta com isso. Se já lá estiverem, tem de responder depressa.
const { spawn, execFileSync } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const [, , exe, data] = process.argv;
const T0 = Date.now(), fresh = !fs.existsSync(path.join(data, 'models', 'onnx-community', 'whisper-small', 'onnx', 'decoder_model_merged_quantized.onnx'));
const log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1), ...a);
const PORT = 9333;
const msg = (blocks, stop) => [
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } },
  ...blocks.flatMap(([content_block, delta], index) => [{ type: 'content_block_start', index, content_block }, { type: 'content_block_delta', index, delta }, { type: 'content_block_stop', index }]),
  { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 5 } }, { type: 'message_stop' }];
const server = http.createServer(async (req, res) => {
  let b = ''; for await (const c of req) b += c;
  if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens')) return res.writeHead(404).end('{}');
  const body = JSON.parse(b);
  const named = (n) => (body.tools || []).find((t) => t.name.endsWith(n))?.name;
  const events = named('open_app') && !JSON.stringify(body.messages).includes('tool_result')
    ? msg([[{ type: 'tool_use', id: 'toolu_1', name: named('current_time'), input: {} }, { type: 'input_json_delta', partial_json: '{}' }],
      [{ type: 'tool_use', id: 'toolu_2', name: named('open_app'), input: {} }, { type: 'input_json_delta', partial_json: '{"name":"Bloco de Notas"}' }]], 'tool_use')
    : msg([[{ type: 'text', text: '' }, { type: 'text_delta', text: 'São nove e meia da noite e já abri o Bloco de Notas. Is there anything else?' }]], 'end_turn');
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
});
const notepads = () => [...execFileSync('tasklist', ['/FI', 'IMAGENAME eq notepad.exe', '/FO', 'CSV', '/NH']).toString().matchAll(/^"notepad\.exe","(\d+)"/gim)].map((m) => m[1]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function wait(what, fn, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) { log('ok:', what); return v; } await sleep(100); }
  throw new Error(`Demorou demais: ${what}`);
}
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const env = { ...process.env, OPENSKYDIVE_DATA: data, ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}` };
  const child = spawn(exe, [`--remote-debugging-port=${PORT}`, '--mute-audio', '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${path.join(__dirname, 'audio', 'chamada.wav')}%noloop`], { env, stdio: 'ignore' });
  let ws, n = 0, code = 0;
  const pending = new Map();
  const cdp = (method, params) => new Promise((r) => { pending.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true })).result?.value;
  const logText = () => js(`[...document.querySelectorAll('#log p')].map(p=>p.className+': '+p.textContent).join('\\n')`);
  const before = notepads();
  try {
    const join = async (name, what) => { const p = await wait(what, async () => (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.type === 'page' && x.url.includes(name)), 60000); pending.clear(); ws = new WebSocket(p.webSocketDebuggerUrl); ws.onmessage = (m) => { const r = JSON.parse(m.data); pending.get(r.id)?.(r.result); pending.delete(r.id); }; await new Promise((r) => { ws.onopen = r; }); };
    const put = (o) => js(`for(const [k,v] of Object.entries(${JSON.stringify(o)})){const x=document.getElementById(k);if(typeof v==='boolean')x.checked=v;else x.value=v}`), PASS = 'guarda-chuva azul 7';
    // Sem conta não se usa: cria uma, inventada, e entra logo.
    await join('login.html', 'abre na página de entrada'); await wait('pronta a criar conta', () => js(`!!info&&!document.getElementById('p-create').hidden`), 10000);
    await put({ 'c-name': 'Conta Teste', 'c-email': 'conta.inventada@exemplo.pt', 'c-pass': PASS, 'c-pass2': PASS, 'c-keep': true, 'c-ok': true }); await js(`document.getElementById('create').requestSubmit()`);
    await wait('conta criada', () => js(`/^[A-Z0-9-]{29}$/.test(document.getElementById('new-code').textContent)`), 25000); js(`document.getElementById('saved').click();document.getElementById('fresh').requestSubmit()`).catch(() => {}); await join('index.html', 'entrou');
    await wait('configuração', () => js(`!document.getElementById('setup').hidden`), 10000);
    await js(`document.querySelector('[name=provider][value=claudecode]').click()`);
    await sleep(400);
    await js(`document.getElementById('key').value='sk-ant-teste';document.getElementById('key-form').requestSubmit()`);
    await wait('chave testada', () => js(`document.getElementById('result').classList.contains('ok')`), 40000);
    for (let i = 0; i < 3; i++) { await js(`document.getElementById('continue').click()`); await new Promise((r) => setTimeout(r, 300)); } // os três passos da primeira abertura
    const status = () => js(`document.getElementById('status').textContent`);
    let last; const poll = setInterval(async () => { const v = await status(); if (v !== last) log('estado:', (last = v)); }, 100);
    await wait('a falar', async () => (await status()) === 'A falar', fresh ? 110000 : 45000);
    await wait('volta a ouvir', async () => (await status()) === 'Estou a ouvir', 25000);
    clearInterval(poll);
    const opened = await wait('Bloco de Notas aberto', async () => { const n = notepads().filter((p) => !before.includes(p)); return n.length && n; }, 5000);
    for (const pid of opened) execFileSync('taskkill', ['/PID', pid]); // só o que este teste abriu
    // Sai da conta: o programa reinicia mesmo, mostra outra vez a página de entrada, e o login automático abre com um clique.
    await js(`setMic(false);document.getElementById('open-setup').click()`); await sleep(300); await js(`openTab('account')`); await sleep(300); js(`document.getElementById('acc-out').click()`).catch(() => {});
    await wait('o programa fechou', async () => child.exitCode !== null, 15000); await join('login.html', 'voltou a abrir na página de entrada'); await wait('tem o login automático', () => js(`document.getElementById('keep').checked&&!document.getElementById('keep-ready').hidden`), 8000);
    await sleep(1500); if (!await js(`!!info`)) throw new Error('passou à frente sozinho'); js(`document.getElementById('go').click()`).catch(() => {}); await join('index.html', 'entrou só com a caixa e Entrar'); await wait('os dados vieram', () => js(`typeof config==='object'&&config?.provider==='claudecode'&&config.hasKey.claudecode===true`), 10000);
    log('EXE OK', fresh ? '(a descarregar os modelos)' : '(modelos já no PC)');
  } catch (e) { log('EXE FALHOU', e.message); code = 1; }
  if (ws) { log('\n' + await logText()); await Promise.race([cdp('Browser.close'), sleep(3000)]); }
  await Promise.race([new Promise((r) => child.on('exit', r)), sleep(6000)]);
  if (child.exitCode === null) { try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F']); } catch {} }
  // Se o teste parou a meio do reinício, fecha só o programa que ele próprio abriu (reconhece-se pela porta de testes).
  try { execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "name='openskydive.exe'" | ? { $_.CommandLine -match 'remote-debugging-port=${PORT}' -and $_.CommandLine -notmatch '--type=' } | % { taskkill /PID $_.ProcessId /T /F }`]); } catch {}
  process.exit(code);
})();
