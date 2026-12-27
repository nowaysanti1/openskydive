'use strict';
// IA local através do Ollama, se já estiver neste PC. A app nunca o instala nem descarrega modelos sem o utilizador carregar no botão.
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ApiError, request } = require('./http');

const BASE = process.env.OPENSKYDIVE_OLLAMA || 'http://127.0.0.1:11434';
const GB = 2 ** 30;
// memory: medida com cada modelo carregado (null = ainda não medida, estima-se pelo ficheiro). download: tamanho no registo do Ollama.
const MODELS = {
  'qwen3.5:2b': { download: 2.5 * GB, memory: 2.21 * GB },
  'qwen3.5:0.8b': { download: 1.23 * GB, memory: null },
};
const OPTIONS = { num_ctx: 4096, num_predict: 220, temperature: 0.4 };
let KEEP = '15m'; // num jogo solta logo a memória
const keep = (v) => { KEEP = v; };
let child = null;

function findExe() {
  const spots = [path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama'), ...(process.env.PATH || '').split(path.delimiter)];
  return spots.filter(Boolean).map((d) => path.join(d, 'ollama.exe')).find((f) => fs.existsSync(f)) || null;
}
const modelsDir = () => process.env.OLLAMA_MODELS || path.join(os.homedir(), '.ollama', 'models');
const isInstalled = (model) => fs.existsSync(path.join(modelsDir(), 'manifests', 'registry.ollama.ai', 'library', ...model.split(':')));
const alive = () => fetch(BASE, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);

async function start() {
  if (await alive()) return;
  const exe = findExe();
  if (!exe) throw new ApiError('noollama');
  if (!child) {
    const p = child = spawn(exe, ['serve'], { stdio: 'ignore', windowsHide: true, env: { ...process.env, OLLAMA_HOST: new URL(BASE).host } });
    p.on('error', () => { if (child === p) child = null; });
    p.on('exit', () => { if (child === p) child = null; });
  }
  for (let i = 0; i < 60; i++) { if (await alive()) return; await new Promise((r) => setTimeout(r, 250)); }
  throw new ApiError('localai', 'Ollama');
}
const used = new Set();
// Durante um jogo: solta só os modelos que a app carregou. Devolve quais eram.
async function release() {
  const mine = []; for (const m of used) if (await loaded(m)) { mine.push(m); await fetch(`${BASE}/api/generate`, { method: 'POST', body: JSON.stringify({ model: m, keep_alive: 0 }), signal: AbortSignal.timeout(5000) }).then((r) => r.text()).catch(() => {}); }
  const own = child; if (own) stop();
  return mine;
}
const usedMemory = async () => { if (child) return 0; let n = 0; for (const m of used) n += await loaded(m); return n; }; // sendo filho da app, já conta com ela
// Só desliga o Ollama se foi a app a ligá-lo; se já estava aberto, apenas liberta a memória do modelo.
function stop() {
  if (!child) {
    for (const m of used) try { execFileSync(findExe(), ['stop', m], { stdio: 'ignore', windowsHide: true, timeout: 3000 }); } catch {}
    return;
  }
  try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch {}
  child = null;
}

const post = async (route, body, signal) => {
  try { return await request(`${BASE}${route}`, { method: 'POST', body: JSON.stringify(body), signal }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw new ApiError('localai', e.message); }
};
async function* lines(res) {
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    const parts = buf.split('\n');
    buf = parts.pop();
    for (const l of parts) if (l.trim()) { const j = JSON.parse(l); if (j.error) throw new ApiError('localai', j.error); yield j; }
  }
}

async function pull(model, onProgress, signal) {
  await start();
  const layers = new Map();
  for await (const j of lines(await post('/api/pull', { model }, signal))) {
    if (!j.total) continue;
    layers.set(j.digest, [j.completed || 0, j.total]);
    let done = 0, total = 0;
    for (const [d, t] of layers.values()) { done += d; total += t; }
    onProgress(Math.floor((done / total) * 100));
  }
}

const body = (model, messages, stream, extra) => used.add(model) && ({ model, messages, stream, think: false, keep_alive: KEEP, options: { ...OPTIONS, ...extra } });
// Carrega o modelo e deixa as instruções já lidas.
async function warm(model, system, signal) {
  await start();
  await (await post('/api/chat', body(model, [{ role: 'system', content: system }, { role: 'user', content: 'Olá' }], false, { num_predict: 1 }), signal)).json();
}
// Mede neste PC: segundos até arrancar, segundos de uma resposta curta e memória ocupada.
async function measure(model, system, question, signal) {
  await start();
  await (await post('/api/generate', { model, keep_alive: 0 }, signal)).text(); // mede sempre a partir do zero
  for (let i = 0; i < 20 && await loaded(model); i++) await new Promise((r) => setTimeout(r, 200));
  const t0 = Date.now();
  await warm(model, system, signal);
  const t1 = Date.now();
  const r = await (await post('/api/chat', body(model, [{ role: 'system', content: system }, { role: 'user', content: question }], false), signal)).json();
  if (!r.message?.content?.trim()) throw new ApiError('localai', 'empty');
  const reply = (Date.now() - t1) / 1000;
  const memory = await loaded(model);
  return { load: (t1 - t0) / 1000, reply, memory };
}
const loaded = (model) => fetch(`${BASE}/api/ps`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).then((j) => j.models?.find((m) => m.name === model)?.size || 0, () => 0);

async function* chat(model, messages, signal) {
  await start();
  for await (const j of lines(await post('/api/chat', body(model, messages, true), signal))) if (j.message?.content) yield j.message.content;
}
module.exports = { keep, release, usedMemory, MODELS, findExe, modelsDir, isInstalled, start, stop, pull, warm, measure, loaded, chat };
