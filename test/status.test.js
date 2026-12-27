'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { describe, statusOrder } = require('../src/pcstatus'), { slash } = require('../src/slash'), { createTools } = require('../src/tools'), { parseCommands } = require('../src/commands');
const GB = 1024 ** 3, app = (name, label, memory, cpu = 0) => ({ name, label, memory: memory * GB, cpu });
const pc = (x = {}) => ({ cpu: 10, total: 8 * GB, free: 4 * GB, hours: 5, busy: 2, drive: 'C:', size: 400 * GB, space: 100 * GB, apps: [app('chrome', 'Google Chrome', 2.1), app('Discord', 'Discord', 0.6), app('svchost', 'Windows', 3, 50)], ...x });
test('memória cheia: diz quem gasta e como fechar, sem fechar', () => {
  const d = describe(pc({ free: 0.5 * GB }));
  assert.match(d.say.pt, /memória está quase cheia, a 94%.*Google Chrome \(2,1 GB\)/); assert.match(d.say.pt, /diz "fecha Google Chrome"\. Não fechei nada/); assert.match(d.say.en, /Google Chrome \(2\.1 GB\).*I haven't closed anything/);
});
test('nunca aconselha a fechar peças do Windows, o antivírus ou a si próprio', () => {
  const d = describe(pc({ cpu: 95, free: 0.4 * GB, apps: [app('svchost', 'Host', 3, 60), app('MsMpEng', 'Antimalware', 1, 30), app('OpenSkydive', 'OpenSkydive', 1, 20)] }));
  assert.doesNotMatch(d.say.pt, /fecha /); assert.match(d.say.pt, /antivírus está a fazer uma verificação/); assert.match(d.say.pt, /eu, o OpenSkydive/); assert.doesNotMatch(d.say.pt, /svchost|Host/);
});
test('disco, processador, tudo bem e PC ligado há muito', () => {
  assert.match(describe(pc({ space: 3 * GB })).say.pt, /pouco espaço: 3 GB livres/); assert.match(describe(pc({ busy: 99 })).say.pt, /disco está a trabalhar a 99%/); assert.match(describe(pc({ busy: -1 })).label, /^CPU 10% · RAM 50%$/);
  assert.match(describe(pc({ cpu: 92, apps: [app('jogo', '', 1, 80)] })).say.pt, /processador está a 92%, sobretudo por causa de jogo \(80%\)/);
  assert.match(describe(pc()).say.pt, /nada está sobrecarregado/); assert.match(describe(pc({ hours: 24 * 9 })).say.pt, /ligado há 9 dias/); assert.match(describe(pc(), 'disk').say.pt, /^Há 100 GB livres no disco C:, de 400 GB\.$/);
});
test('perceber o pedido sem IA', () => {
  for (const q of ['Porque é que o PC está lento?', 'o meu computador está muito lento', 'Why is my PC so slow?', 'como está o PC?', 'estado do pc']) assert.deepEqual(statusOrder(q), { name: 'pc_status', input: {} }, q);
  for (const [q, focus] of [['O que está a gastar a memória?', 'memory'], ['what is using my cpu', 'cpu'], ['Quanto espaço tenho no disco?', 'disk']]) assert.deepEqual(statusOrder(q)?.input, { focus }, q);
  for (const q of ['fala mais devagar', 'porque é que o carro é lento', 'põe a música mais lenta', 'lento']) assert.equal(statusOrder(q), null, q);
  assert.equal(parseCommands('porque é que o pc está lento')?.[0].name, 'pc_status'); assert.equal(slash('/estado disco').commands[0].input.focus, 'disk'); assert.ok(slash('/estado banana').show);
});
test('só mede: o único pedido ao Windows é ler', async () => {
  const calls = []; const t = createTools({ helper: { call: async (op, a) => { calls.push(op); return pc(); } }, openExternal: async () => {}, onAction() {}, setWake() {}, memory: {}, permissions: () => ({ close: 'auto' }) });
  t.beginTurn('porque está lento'); const r = await t.runTool('pc_status', {}); assert.ok(!r.error); assert.deepEqual(calls, ['status']); assert.ok(t.definitions.some((d) => d.name === 'pc_status'));
});
test('PC tão ocupado que nem mede: responde na mesma', async () => {
  const { createPcStatus } = require('../src/pcstatus'); const r = await createPcStatus({ helper: { call: () => new Promise(() => {}) }, patience: 20 }).pc_status({});
  assert.equal(r.code, 'toobusy'); assert.match(r.say.pt, /Espera um minuto/);
});
