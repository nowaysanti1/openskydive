'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Gaming, measure, gamingOrder, isGame, heavyApps, HANDS } = require('../src/gaming'), { slash } = require('../src/slash'), { createTools } = require('../src/tools');
const MB = 1048576, W = (path) => ({ pid: 5, path, full: true, exclusive: false });

test('gaming: reconhece jogos em ecrã inteiro, e não filmes nem o Windows', () => {
  for (const p of ['D:\\SteamLibrary\\steamapps\\common\\Hades\\Hades.exe', 'C:\\Riot Games\\VALORANT\\live\\ShooterGame\\Binaries\\Win64\\VALORANT-Win64-Shipping.exe', 'C:\\Games\\Doom\\doom.exe']) assert.ok(isGame(W(p)), p);
  assert.ok(isGame(W('C:\\Coisas\\meu.exe'), ['c:\\coisas\\MEU.exe']), 'lista do Windows'); assert.ok(isGame({ ...W('C:\\x\\y.exe'), exclusive: true }));
  for (const p of ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe', 'C:\\Windows\\explorer.exe', 'C:\\Program Files (x86)\\Steam\\steam.exe', 'C:\\Office\\POWERPNT.EXE']) assert.ok(!isGame({ ...W(p), exclusive: true }), p);
  assert.ok(!isGame(W('C:\\Programas\\editor.exe'))); assert.ok(!isGame({ ...W('C:\\Games\\a.exe'), full: false })); assert.ok(!isGame(W('')));
});
test('gaming: nunca propõe fechar o Windows, antivírus, proteção contra batota, lojas nem o jogo', () => {
  const names = ['explorer', 'MsMpEng', 'EasyAntiCheat', 'BEService', 'vgc', 'vgtray', 'steam', 'EpicGamesLauncher', 'avastui', 'hades', 'jogo2', 'openskydive', 'chrome', 'photoshop', 'leve', 'semjanela'];
  const apps = names.map((name, i) => ({ name, label: name, memory: (name === 'leve' ? 50 : 300 + i) * MB })), wins = names.filter((n) => n !== 'semjanela').map((process) => ({ process, path: process === 'jogo2' ? 'E:\\steamapps\\common\\x\\jogo2.exe' : `C:\\p\\${process}.exe` }));
  assert.deepEqual(heavyApps(apps, wins, { game: 'Hades' }).map((a) => a.name), ['photoshop', 'chrome']);
});
const rig = (over = {}) => {
  const log = [], prio = new Map([[1, 0], [2, 0], [3, 15]]), s = { auto: false, front: null, up: new Set([5]) };
  const g = new Gaming({ settle: 0, sleep: async () => {}, auto: () => s.auto, front: async () => s.front, known: async () => [], idle: async () => log.push('idle'), changed: () => {}, running: (p) => s.up.has(p), usage: async () => ({ memory: 1, cpu: 1, ids: [1, 2, 3, 99] }),
    free: async () => { log.push('free'); return { kept: [], back: async () => log.push('back') }; }, priority: { getPriority: (i) => { if (!prio.has(i)) throw new Error('x'); return prio.get(i); }, setPriority: (i, v) => prio.set(i, v) }, ...over });
  return { g, log, prio, s };
};
test('gaming: larga o que pesa depois da conversa acabar, e repõe tudo igual', async () => {
  const { g, log, prio } = rig(); await g.enter(); assert.deepEqual(log, ['idle', 'free']); assert.deepEqual([...prio.values()], [10, 10, 15], 'quem já estava mais baixo não sobe');
  assert.ok(g.view().before && g.view().after); await g.leave(); assert.deepEqual(log, ['idle', 'free', 'back']); assert.deepEqual([...prio.values()], [0, 0, 15]); await g.leave(); assert.equal(log.length, 3);
});
test('gaming: sair a meio de entrar também repõe', async () => {
  let go; const { g, log, prio } = rig({ idle: () => new Promise((r) => { go = r; }) }); g.enter(); await new Promise((r) => setTimeout(r, 5)); const p = g.leave(); go(); await p; assert.ok(!log.includes('free')); assert.equal(prio.get(1), 0);
  const r = rig(); let hold; r.g.free = () => new Promise((ok) => { hold = () => ok({ back: async () => r.log.push('back') }); }); r.g.enter(); await new Promise((x) => setTimeout(x, 5)); const q = r.g.leave(); hold(); await q; assert.ok(r.log.includes('back')); assert.equal(r.prio.get(1), 0);
});
test('gaming: sozinho só com a opção ligada, e desliga quando o jogo fecha', async () => {
  const { g, s } = rig(); s.front = W('C:\\Games\\a.exe'); await g.tick(); await g.tick(); assert.equal(g.on, false);
  s.auto = true; await g.tick(); assert.equal(g.on, false, 'espera por uma segunda vez'); await g.tick(); assert.ok(g.on); assert.equal(g.view().game, 'a'); await g.job;
  s.front = { full: false, pid: 9 }; await g.tick(); assert.ok(g.on, 'sair do jogo por um momento não conta'); s.up.clear(); await g.tick(); assert.equal(g.on, false);
  s.up.add(5); s.front = W('C:\\Games\\a.exe'); await g.tick(); await g.tick(); assert.ok(g.on); g.leave(); await g.tick(); await g.tick(); assert.equal(g.on, false, 'quem o desligou à mão não o vê voltar neste jogo');
  await g.enter(); s.up.clear(); await g.tick(); assert.ok(g.on, 'ligado à mão só se desliga à mão');
});
test('gaming: ordens por voz e por escrito', () => {
  for (const t of ['Liga o modo gaming.', 'Ativa o modo jogo', 'modo gaming', 'Turn on gaming mode', 'Vou jogar']) assert.deepEqual(gamingOrder(t)?.input, { on: true }, t);
  for (const t of ['Sai do modo gaming', 'Desliga o modo jogo.', 'Turn off gaming mode', 'Já acabei de jogar']) assert.deepEqual(gamingOrder(t)?.input, { on: false }, t);
  for (const t of ['Que jogo me aconselhas?', 'Quem ganhou o jogo?', 'abre o jogo', 'liga o jogo', 'O que é o modo gaming?', 'vou jogar futebol amanhã']) assert.equal(gamingOrder(t), null, t);
  assert.deepEqual(slash('/gaming').commands[0].input, { on: true }); assert.deepEqual(slash('/jogo sair').commands[0].input, { on: false }); assert.ok(slash('/gaming xpto').show);
});
test('gaming: durante o jogo recusa teclas, rato e desenhos no ecrã', async () => {
  const gaming = { on: true, set: async () => ({ text: 'ok' }) }, used = []; const t = createTools({ helper: { call: async (op) => { used.push(op); return []; } }, openExternal: () => {}, onAction: () => {}, memory: {}, gaming });
  for (const n of HANDS) { const r = await t.runTool(n, { action: 'play_pause' }); assert.equal(r.code, 'gaming', n); } assert.deepEqual(used, []); gaming.on = false; assert.ok(!(await t.runTool('media_control', { action: 'play_pause' })).error);
});
test('gaming: mede o processador entre duas leituras, só dos processos que lá estão nas duas', async () => {
  let n = 0, t = 0; const r = await measure(async () => [{ memory: 9, times: { 1: 100, 2: 50 } }, { memory: 5, times: { 1: 300, 3: 999 } }][n++], async () => { t = 1000; }, 4, () => t); assert.deepEqual(r, { memory: 5, cpu: 5, ids: [1, 3] });
});
test('gaming: a IA do PC só solta os modelos que a app usou', async () => {
  const real = globalThis.fetch, posts = []; const ollama = require('../src/providers/ollama');
  globalThis.fetch = async (u, o) => { if (String(u).endsWith('/api/ps')) return new Response(JSON.stringify({ models: [{ name: 'meu', size: 5 }, { name: 'dele', size: 7 }] })); posts.push(JSON.parse(o?.body || '{}')); return new Response('{"message":{"content":"ok"},"done":true}\n'); };
  try { for await (const x of ollama.chat('meu', [], AbortSignal.timeout(3000))) void x; posts.length = 0; assert.equal(await ollama.usedMemory(), 5); assert.deepEqual(await ollama.release(), ['meu']); assert.deepEqual(posts, [{ model: 'meu', keep_alive: 0 }]); } finally { globalThis.fetch = real; }
});
