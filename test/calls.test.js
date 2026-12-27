'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CallWatch, DEFAULT_CALL_APPS } = require('../src/calls');
const { Segmenter } = require('../src/vad');
const { isNoise } = require('../src/text');
const { Conversation } = require('../src/conversation');

function watch(over = {}) {
  let now = 0; const log = [];
  const settings = { on: true, apps: { ...DEFAULT_CALL_APPS }, extra: [], ...over };
  const w = new CallWatch({ settings: () => settings, changed: (v) => log.push(v && `${v.kind} ${v.id}`), now: () => now });
  const go = (ms) => { for (const end = now + ms; now < end;) { now += 500; w.tick(); } };
  return { w, log, go, settings };
}
test('chamadas: microfone usado por outra app silencia, e no fim volta', () => {
  const { w, log, go } = watch();
  w.feed('m whatsapp.root'); assert.deepEqual(log, ['call whatsapp']);
  w.feed(''); go(1000); w.feed('m msedgewebview2<whatsapp.root'); go(5000); assert.equal(log.length, 1, 'trocar de auscultadores não acaba a chamada');
  w.feed(''); go(4000); assert.deepEqual(log, ['call whatsapp', null]);
});
test('chamadas: um toque com pausas conta, o aviso de uma mensagem não', () => {
  const { w, log, go } = watch();
  w.feed('s msedgewebview2<whatsapp.root'); go(500); w.feed(''); go(10000); assert.deepEqual(log, []);
  for (let i = 0; i < 4; i++) { w.feed('s msedgewebview2<whatsapp.root'); go(1500); w.feed(''); go(3000); }
  assert.deepEqual(log, ['ring whatsapp']);
  w.feed('m whatsapp.root|s whatsapp.root'); assert.equal(log.at(-1), 'call whatsapp');
  w.feed(''); go(8000); assert.equal(log.at(-1), null);
});
test('chamadas: música, vídeos e apps desligadas não silenciam', () => {
  const { w, log, go } = watch({ apps: { ...DEFAULT_CALL_APPS, discord: false } });
  w.feed('s spotify|s chrome<chrome|m discord|m gravador'); go(20000);
  assert.deepEqual(log, []); assert.deepEqual(w.others(), ['gravador']);
  w.feed('m chrome<chrome'); assert.deepEqual(log, ['call browser']);
});
test('chamadas: app junta pela pessoa, e desligar tudo a meio', () => {
  const { w, log, settings } = watch({ extra: ['gravador'] });
  w.feed('m gravador'); assert.deepEqual(log, ['call gravador']);
  settings.on = false; w.tick(); assert.equal(log.at(-1), null);
});
test('VAD: toques com picos soltos não contam como voz; voz depois de música conta sem a música toda', () => {
  const ev = [], s = new Segmenter((t, p) => ev.push([t, p?.length / 512]));
  const run = (p, n) => { for (let i = 0; i < n; i++) s.push(new Float32Array(512), p); };
  for (let i = 0; i < 20; i++) { run(0.65, 8); run(0.88, 3); run(0.2, 4); }
  run(0.05, 40); assert.deepEqual(ev, []);
  run(0.6, 300); run(0.95, 30); run(0.05, 30);
  assert.deepEqual(ev.map((e) => e[0]).filter((t) => t !== 'pause' && t !== 'early'), ['start', 'end']); assert.ok(ev.at(-1)[1] < 100);
});
test('texto inventado pela transcrição é ignorado', () => {
  for (const x of ['you', 'Beep Beep', 'BOOM BOOM', 'Legendas pela comunidade Amara.org']) assert.ok(isNoise(x), x);
  for (const x of ['Do you know?', 'Música', 'Obrigado.', 'Sim.']) assert.ok(!isNoise(x), x);
});
test('conversa: uma chamada cala-o, mas o pedido acaba por escrito', async () => {
  let release, quiet = false; const log = [];
  const c = new Conversation({ settings: () => ({ language: 'pt', chat: {} }), tools: { definitions: [] }, transcribe: async () => 'olá',
    synthesize: async (t) => (quiet ? null : t), emit: (t, d) => log.push([t, d]),
    provider: () => ({ async *chat() { yield { text: 'Primeira frase. ' }; await new Promise((r) => { release = r; }); yield { text: 'Segunda frase.' }; } }) });
  const p = c.onText('conta'); await new Promise((r) => setTimeout(r, 20));
  assert.equal(c.state, 'speaking'); quiet = true; c.hush();
  assert.ok(log.some((e) => e[0] === 'audio-stop')); release(); await p;
  assert.deepEqual(log.filter((e) => e[0] === 'audio').map((e) => e[1]), ['Primeira frase.']);
  assert.equal(log.find((e) => e[0] === 'reply-end')[1], 'Primeira frase. Segunda frase.'); assert.equal(c.state, 'listening');
});
