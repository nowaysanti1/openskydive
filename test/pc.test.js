'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createTools } = require('../src/tools');
const { pcOrder } = require('../src/pccontrol');
const { parseWhen, nextTime, sayWhen } = require('../src/when');
const { Reminders, createReminderTool, reminderOrder, dueText } = require('../src/plugins/reminders');
const { slash } = require('../src/slash');
const { FEATURES, matchFeatures, nearestFeature, featureNames } = require('../ui/features');
const { GROUPS } = require('../src/permissions');

function kit({ permissions = {}, volume = 30, brightness = 60, sound = 40 } = {}) {
  const calls = [], actions = [], timers = [];
  const helper = { call: async (op, a) => {
    calls.push([op, a]);
    if (op === 'apps') return [{ name: 'Spotify', id: 'C:\\Spotify\\Spotify.exe' }];
    if (op === 'windows') return [];
    return { volume, brightness, 'app-volume': sound, lock: true, power: true }[op];
  } };
  const tools = createTools({ helper, openExternal: async () => {}, onAction: (a) => actions.push(a), setWake() {}, memory: {}, permissions: () => permissions, shot: async () => 'C:\\x\\Captura.png', later: (fn, ms) => { timers.push([fn, ms]); return timers.length; } });
  return { tools, calls, actions, timers, power: () => calls.filter(([op]) => op === 'power') };
}

test('desligar só com um sim na frase seguinte, e com tempo para cancelar', async () => {
  for (const action of ['shutdown', 'restart', 'sleep']) {
    const k = kit();
    k.tools.beginTurn('desliga o pc, sim');
    assert.equal((await k.tools.runTool('power', { action })).code, 'confirmdo');
    assert.equal((await k.tools.runTool('power', { action })).code, 'confirmdo'); // insistir na mesma frase não vale
    k.tools.beginTurn('não'); assert.equal((await k.tools.runTool('power', { action })).code, 'confirmdo');
    k.tools.beginTurn('sim'); assert.ok(!(await k.tools.runTool('power', { action })).error);
    assert.equal(k.power().length, 0); assert.equal(k.timers[0][1], 10_000);
    k.timers[0][0](); assert.deepEqual(k.power(), [['power', { action }]]);
  }
});
test('o sim a uma ação não serve para outra', async () => {
  const k = kit();
  k.tools.beginTurn('suspende'); await k.tools.runTool('power', { action: 'sleep' });
  k.tools.beginTurn('sim'); assert.equal((await k.tools.runTool('power', { action: 'shutdown' })).code, 'confirmdo');
});
test('nas Permissões: nunca desliga mesmo; perguntar não pergunta duas vezes', async () => {
  const never = kit({ permissions: { pc: 'never' } });
  never.tools.beginTurn('sim'); assert.equal((await never.tools.runTool('power', { action: 'shutdown' })).code, 'forbidden');
  assert.ok(!never.tools.definitions.some((d) => GROUPS.pc.includes(d.name)));
  const ask = kit({ permissions: { pc: 'ask', media: 'ask' } });
  ask.tools.beginTurn('desliga'); await ask.tools.runTool('power', { action: 'shutdown' });
  ask.tools.beginTurn('sim'); assert.ok(!(await ask.tools.runTool('power', { action: 'shutdown' })).error);
  ask.tools.beginTurn('volume a 30'); assert.equal((await ask.tools.runTool('set_volume', { level: 30 })).code, 'confirmdo');
  assert.ok(!ask.calls.some(([op]) => op === 'volume'));
});
test('cancelar tudo também cancela o desligar', async () => {
  const k = kit();
  k.tools.beginTurn('desliga'); await k.tools.runTool('power', { action: 'shutdown' });
  k.tools.beginTurn('sim'); await k.tools.runTool('power', { action: 'shutdown' });
  k.tools.cancel(true); assert.equal(k.actions.at(-1).name, 'power_cancel');
  assert.equal((await k.tools.runTool('power', { action: 'cancel' })).code, 'nopower');
});
test('volume, brilho e programas sem som', async () => {
  const k = kit(); k.tools.beginTurn('x');
  await k.tools.runTool('set_volume', { level: 250 }); assert.deepEqual(k.calls.at(-1), ['volume', { level: 100, change: 0, mute: 0 }]);
  await k.tools.runTool('set_volume', { change: -10 }); assert.deepEqual(k.calls.at(-1), ['volume', { level: -1, change: -10, mute: -1 }]);
  await k.tools.runTool('set_volume', { level: 20, app: 'spotify' }); assert.equal(k.calls.at(-1)[0], 'app-volume'); assert.ok(k.calls.at(-1)[1].names.some((n) => /spotify/i.test(n)));
  assert.equal((await k.tools.runTool('set_volume', {})).code, 'badvolume');
  assert.equal((await kit({ sound: -1 }).tools.runTool('set_volume', { level: 20, app: 'Spotify' })).code, 'nosound');
  assert.equal((await kit({ brightness: -1 }).tools.runTool('brightness', { level: 20 })).code, 'nobrightness');
});
test('ordens ditas, em português e inglês', () => {
  const is = (s, name, input) => assert.deepEqual(pcOrder(s), { name, input }, s);
  is('põe o volume a 30', 'set_volume', { level: 30 }); is('set the volume to 30 percent', 'set_volume', { level: 30 });
  is('põe o volume do Spotify a 20', 'set_volume', { level: 20, app: 'spotify' }); is('baixa o volume do Spotify', 'set_volume', { change: -10, app: 'spotify' });
  is('volume do computador a 50', 'set_volume', { level: 50 }); is('aumenta o brilho', 'brightness', { change: 15 });
  is('tira uma captura do ecrã', 'take_screenshot', {}); is('bloqueia o PC', 'lock_pc', {}); is('lock the PC', 'lock_pc', {});
  is('desliga o computador', 'power', { action: 'shutdown' }); is('restart the PC', 'power', { action: 'restart' });
  for (const s of ['desliga a luz', 'desliga o Spotify', 'desligar', 'fala-me do volume de um cubo', 'como desligo o pc']) assert.equal(pcOrder(s), null, s);
});

const NOW = new Date(2026, 11, 26, 18, 40);
test('datas: impossíveis recusadas, sem hora não inventa', () => {
  assert.equal(parseWhen('dia 31 de fevereiro às 9', NOW), null); assert.equal(parseWhen('às 25', NOW), null);
  assert.equal(parseWhen('amanhã estudar', NOW).at, undefined); assert.equal(parseWhen('comprar 2 pães', NOW), null);
  assert.equal(parseWhen('dia 29 de fevereiro de 2028 às 9', NOW).at.getMonth(), 1);
});
test('repetições mantêm a hora do relógio, também na mudança de hora e no fim do mês', () => {
  const winter = new Date(2027, 2, 27, 9, 0).getTime();
  const n = new Date(nextTime(winter, 'daily', winter)); assert.deepEqual([n.getDate(), n.getHours()], [28, 9]);
  const jan = new Date(2027, 0, 31, 8, 0).getTime(), feb = nextTime(jan, 'monthly', jan, 31), mar = nextTime(feb, 'monthly', feb, 31);
  assert.equal(new Date(feb).getDate(), 28); assert.equal(new Date(mar).getDate(), 31);
  const fri = new Date(2027, 0, 1, 8, 0).getTime(); assert.equal(new Date(nextTime(fri, 'weekdays', fri)).getDay(), 1);
});
test('dizer a data', () => {
  assert.equal(sayWhen(new Date(2026, 11, 27, 9, 0), 'none', false, NOW), 'amanhã às 09:00');
  assert.equal(sayWhen(new Date(2026, 11, 27, 1, 0), 'none', false, NOW), 'amanhã à 01:00');
  assert.match(sayWhen(new Date(2027, 0, 1, 17, 0), 'weekly', false, NOW), /^todas as sextas-feiras às 17:00$/);
  assert.match(sayWhen(new Date(2027, 0, 2, 10, 0), 'weekly', false, NOW), /^todos os sábados às 10:00$/);
  assert.equal(sayWhen(new Date(2026, 11, 27, 9, 0), 'daily', true, NOW), 'every day at 09:00');
});
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(`x${s}`), decryptString: (b) => b.toString().slice(1) };
test('lembretes: ficam depois de fechar, avisam uma vez do que passou, e os repetidos continuam', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-r-')); let now = NOW.getTime(); const due = [];
  const open = () => { const r = new Reminders(dir, safe, (x, late) => due.push([x.label, late, x.last]), { now: () => now }); r.setEnabled(true); return r; };
  const a = open();
  assert.equal(a.add({ due: now - 1000, label: 'passado' }), null);
  a.add({ due: now + 3600_000, label: 'estudar' }); a.add({ due: now + 7200_000, repeat: 'daily', label: 'água' }); a.stop();
  now += 3 * 86_400_000; // três dias com o PC desligado
  const b = open(); b.check();
  assert.deepEqual(due.map((x) => x.slice(0, 2)), [['estudar', true], ['água', true]]);
  assert.equal(due[1][2], NOW.getTime() + 7200_000 + 2 * 86_400_000); // a última vez que devia ter tocado
  b.stop(); const c = open(); c.check(); assert.equal(due.length, 2);
  assert.equal(c.list.length, 1); assert.ok(c.list[0].due > now); c.stop();
  fs.rmSync(dir, { recursive: true });
});
test('lembretes: apagar pergunta, e dois parecidos também', async () => {
  const list = [{ id: 'a', due: NOW.getTime() + 1e7, repeat: 'none', label: 'ligar à Ana' }, { id: 'b', due: NOW.getTime() + 2e7, repeat: 'none', label: 'ligar ao Rui' }]; const gone = [];
  let yes = false; const tool = createReminderTool({ reminders: { now: () => NOW.getTime(), list, cancel: (i) => gone.push(i) }, confirmed: () => yes, en: () => false });
  assert.equal((await tool({ action: 'cancel', text: 'ligar' })).code, 'which');
  assert.equal((await tool({ action: 'cancel', text: 'ana' })).code, 'confirmdo'); assert.deepEqual(gone, []);
  yes = true; await tool({ action: 'cancel', text: 'ana' }); assert.deepEqual(gone, ['a']);
  assert.equal((await tool({ action: 'add', text: 'x' })).code, 'needtime');
  assert.match(dueText({ label: 'estudar', last: new Date(2026, 11, 26, 9, 0) }, true, NOW).pt, /hoje às 09:00: estudar/);
});

const { order: fileOrder } = require('../src/files').createFiles({ folders: () => ({}), confirmed: () => false, read: {} });
test('todos os exemplos com barra são percebidos, nas duas línguas', () => {
  const names = new Set();
  for (const f of FEATURES) for (const n of f.cmd ? featureNames(f) : []) { assert.ok(!names.has(n), `nome repetido: ${n}`); names.add(n); }
  for (const f of FEATURES) if (f.cmd) for (const l of ['pt', 'en']) for (const s of f.slash[l]) {
    const r = slash(s, { files: (x) => fileOrder(x, true) }); assert.ok(r.commands || r.ui || r.translate, `${s} => ${JSON.stringify(r)}`);
    assert.ok(!(r.commands || []).some((c) => c.name === 'power' && f.id !== 'pc'));
  }
  for (const f of FEATURES) if (f.perm) assert.ok(GROUPS[f.perm], f.perm);
});
test('comandos: acentos, enganos, plugin desligado e texto a mais', () => {
  assert.equal(slash('/Definições').ui, 'settings'); assert.match(slash('/tenpo').show.pt, /\/tempo/); assert.match(slash('/xpto987').show.pt, /ajuda/);
  assert.match(slash('/lembrete amanhã às 9 estudar', { pluginOn: () => false }).show.pt, /desligado/);
  assert.ok(slash('/pc explode').show); assert.equal(slash('/lembrete daqui a 10 minutos sair').commands[0].name, 'timer');
  assert.equal(slash('/brilho 40').commands[0].input.level, 40); assert.equal(slash('olá'), null);
  assert.equal(matchFeatures('le', false)[0].id, 'reminder'); assert.equal(nearestFeature('volme').id, 'pc');
});
test('ordens de lembretes', () => {
  assert.equal(reminderOrder('lembra-me de estudar', NOW), null);
  assert.deepEqual(reminderOrder('acorda-me às 7', NOW).input, { action: 'add', when: '2026-12-27T07:00', alarm: true });
});
