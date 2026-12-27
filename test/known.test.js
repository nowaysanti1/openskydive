'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { KnownVoices, Gate, phrases, MAX } = require('../src/known'), { features, speechOnly, unit } = require('../src/voiceid'), { Segmenter } = require('../src/vad');
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s).map((b) => b ^ 90), decryptString: (b) => Buffer.from(b).map((x) => x ^ 90).toString() };
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sky-known-'));
// Vozes inventadas: cada pessoa é uma direção, com uma pequena variação em cada frase.
const voice = (who, wobble = 0) => unit(Array.from({ length: 16 }, (_, i) => (i === who ? 1 : 0) + (i === 15 ? wobble : 0)));
const setup = (d = dir(), clock = { t: 1e6 }) => { const said = []; const k = new KnownVoices({ dir: d, safeStorage: safe, print: async () => said.shift() ?? null, now: () => clock.t }); return { k, said, clock, d }; };
async function learn(k, said, name, who) { assert.deepEqual(k.start({ name, agreed: true }), { ok: true }); for (const p of phrases(null)) { said.push({ v: voice(who, 0.1), seconds: p.long ? 2.5 : 0.7 }); await k.heard(null); } }

test('vozes: só aprende com consentimento e nome, e guarda cifrado e sem som', async () => {
  const { k, said, d } = setup();
  assert.equal(k.start({ name: 'Rita', agreed: false }).code, 'agree'); assert.equal(k.start({ name: 'Rita', agreed: 'true' }).code, 'agree'); assert.equal(k.start({ name: ' <> ', agreed: true }).code, 'name');
  await learn(k, said, 'Rita', 0); assert.equal(k.view().result.code, 'learned'); assert.equal(k.view().learning, null);
  assert.deepEqual(fs.readdirSync(d), ['voices.dat']); assert.ok(!fs.readFileSync(path.join(d, 'voices.dat')).includes('Rita'));
  assert.ok(!JSON.stringify(k.view()).includes('long'), 'a impressão nunca vai para a interface');
  const again = setup(d); assert.equal(again.k.people[0].name, 'Rita'); again.said.push({ v: voice(0), seconds: 2 }); assert.equal((await again.k.who()).name, 'Rita');
});
test('vozes: reconhece quem conhece e recusa os outros', async () => {
  const { k, said } = setup(); await learn(k, said, 'Rita', 0); await learn(k, said, 'Rui', 1);
  for (const [who, name] of [[0, 'Rita'], [1, 'Rui']]) { said.push({ v: voice(who, 0.3), seconds: 2 }); assert.equal((await k.who()).name, name); }
  said.push({ v: voice(5), seconds: 2 }); assert.equal(await k.who(), null); assert.equal(await k.who(), null, 'sem fala que chegue');
});
test('vozes: até cinco, sem nomes repetidos, repetir e apagar', async () => {
  const { k, said, d } = setup(); for (let i = 0; i < MAX; i++) await learn(k, said, `P${i}`, i);
  assert.equal(k.start({ name: 'Mais', agreed: true }).code, 'full');
  assert.deepEqual(k.start({ id: 2, agreed: true }), { ok: true }); k.stop(); assert.equal(k.people.length, 5, 'parar a meio não perde a voz antiga');
  k.remove(3); assert.equal(k.people.length, 4); assert.equal(setup(d).k.people.length, 4); assert.equal(k.start({ name: 'p0', agreed: true }).code, 'taken');
});
test('vozes: a meio, pede para repetir se ouvir pouco, demais ou outra pessoa', async () => {
  const { k, said } = setup(); k.start({ name: 'Rita', agreed: true });
  said.push({ v: voice(0), seconds: 0.5 }); await k.heard(); assert.equal(k.view().learning.note, 'short'); assert.equal(k.view().learning.step, 0);
  said.push({ v: voice(0), seconds: 2 }); await k.heard(); assert.equal(k.view().learning.step, 1);
  said.push({ v: voice(4), seconds: 2 }); await k.heard(); assert.equal(k.view().learning.note, 'other'); k.skip(); assert.equal(k.view().learning.step, 1, 'as primeiras não se saltam');
  for (let i = 0; i < 3; i++) { said.push({ v: voice(0), seconds: 2 }); await k.heard(); } said.push({ v: voice(0), seconds: 5 }); await k.heard(); assert.equal(k.view().learning.note, 'long');
  for (let i = 0; i < 4; i++) k.skip(); assert.equal(k.people.length, 1); said.push({ v: voice(0), seconds: 0.6 }); assert.ok(await k.who(), 'sem frases curtas também funciona');
});
test('vozes: avisa quando duas são parecidas, e o teste diz de quem é', async () => {
  const { k, said } = setup(); await learn(k, said, 'Rita', 0); await learn(k, said, 'Rui', 0); assert.deepEqual([k.view().result.code, k.view().result.other], ['twin', 'Rita']);
  k.test(); said.push({ v: voice(0), seconds: 2 }); await k.heard(); assert.equal(k.view().result.code, 'match'); k.test(); said.push({ v: voice(6), seconds: 2 }); await k.heard(); assert.equal(k.view().result.code, 'nomatch');
});
test('vozes: um "sim" logo a seguir precisa de menos certeza, mas só por 20 segundos', async () => {
  const { k, said, clock } = setup(); await learn(k, said, 'Rita', 0); const weak = { v: unit(Array.from({ length: 16 }, (_, i) => (i === 0 ? 0.42 : i === 7 ? 0.9 : 0))), seconds: 0.5 };
  said.push(weak); assert.equal(await k.who(), null); said.push({ v: voice(0), seconds: 2 }); await k.who(); said.push(weak); assert.ok(await k.who());
  clock.t += 21_000; said.push(weak); assert.equal(await k.who(), null); said.push({ v: voice(0), seconds: 2 }); await k.who(); said.push({ ...weak, seconds: 2 }); assert.equal(await k.who(), null, 'uma fala comprida não');
  said.push({ v: voice(0), seconds: 2 }); await k.who(); said.push(weak); assert.equal(await k.who(null, false), null, 'o começo de uma fala de outra pessoa também não');
});

const gateFor = (answers, on = { v: true }) => { const out = [], strangers = [], failed = []; const g = new Gate({ active: () => on.v, who: async () => { const a = answers.shift(); if (a instanceof Error) throw a; return a; }, forward: (m) => out.push(m.type), stranger: () => strangers.push(1), failed: (e) => failed.push(e) }); return { g, out, strangers, failed, on }; };
const say = (g, ...types) => { let last; for (const type of types) last = g.feed({ type, pcm: 1 }); return last; };
test('porta: uma voz desconhecida nunca chega à conversa', async () => {
  const x = gateFor([null, null, null, null]); await say(x.g, 'start', 'sample', 'early', 'pause', 'end'); assert.deepEqual(x.out, []); assert.equal(x.strangers.length, 1);
});
test('porta: uma voz conhecida passa inteira e só é comparada uma vez', async () => {
  const x = gateFor([{ id: 1 }]); await say(x.g, 'start', 'sample', 'early', 'pause', 'end'); assert.deepEqual(x.out, ['start', 'early', 'pause', 'end']); assert.equal(x.strangers.length, 0);
});
test('porta: cada fala é verificada de novo, também os pedidos de seguimento', async () => {
  const x = gateFor([{ id: 1 }, null, null]); await say(x.g, 'start', 'sample', 'end'); await say(x.g, 'start', 'sample', 'end'); assert.deepEqual(x.out, ['start', 'end']); assert.equal(x.strangers.length, 1);
});
test('porta: se a comparação falhar, não deixa passar e avisa', async () => {
  const x = gateFor([new Error('x'), new Error('x')]); await say(x.g, 'start', 'sample', 'end'); assert.deepEqual(x.out, []); assert.equal(x.failed.length, 2);
});
test('porta: o atalho deixa passar uma fala; desligada, passa tudo; reset esquece', async () => {
  const x = gateFor([null, null]); x.g.allowNext(); await say(x.g, 'start', 'end'); assert.deepEqual(x.out, ['start', 'end']); await say(x.g, 'start', 'end'); assert.equal(x.out.length, 2);
  x.on.v = false; await say(x.g, 'start', 'sample', 'end'); assert.deepEqual(x.out.slice(2), ['start', 'end']);
  const y = gateFor([{ id: 1 }]); const p = say(y.g, 'start', 'end'); y.g.reset(); await p; assert.deepEqual(y.out, [], 'depois de desligar o microfone, uma resposta atrasada não conta');
});
test('porta: por cima de um filme, segue só a partir de onde a pessoa começou', async () => {
  const out = [], pcm = (n) => new Float32Array(n * 512).map((_, i) => Math.floor(i / 512)), answers = [null, null, { id: 1 }];
  const g = new Gate({ active: () => true, who: async () => answers.shift(), forward: (m) => out.push(m), stranger: () => {} });
  g.feed({ type: 'start' }); for (const at of [0, 50, 90]) g.feed({ type: 'sample', pcm: pcm(70), at }); await g.feed({ type: 'end', pcm: pcm(200), calm: true });
  assert.deepEqual(out.map((m) => m.type), ['start', 'end']); assert.equal(out[1].pcm[0], 59); assert.equal(out[1].pcm.length, 141 * 512); assert.equal(out[1].calm, true);
  const tried = [], h = new Gate({ active: () => true, who: async (p) => { tried.push(p.length / 512); return tried.length === 2 ? { id: 1 } : null; }, forward: (m) => out.push(m), stranger: () => {} });
  h.feed({ type: 'start' }); await h.feed({ type: 'end', pcm: pcm(200) }); assert.deepEqual(tried, [200, 70]); assert.equal(out.at(-1).pcm[0], 99, 'falou só no fim');
});
test('deteção: só tira amostras quando há vozes conhecidas, uma por segundo', () => {
  for (const on of [false, true]) { const got = [], s = new Segmenter((type, p, at) => type === 'sample' && got.push([p.length / 512, at])); s.sampling = on; for (let i = 0; i < 150; i++) s.push(new Float32Array(512).fill(0.1), 0.95); assert.deepEqual(got.map((x) => x[0]), on ? [42, 70, 70, 70] : []); if (on) assert.deepEqual(got.map((x) => x[1]), [0, 3, 34, 65]); }
});
test('voz: tira o silêncio, repete palavras curtas e as contas não têm valores estranhos', () => {
  const tone = (s) => Float32Array.from({ length: 16000 * s }, (_, i) => 0.2 * Math.sin(i / 9)); assert.equal(speechOnly(new Float32Array(16000)), null); assert.equal(speechOnly(tone(0.1)), null);
  const short = speechOnly(tone(0.5)); assert.equal(short.pcm.length, 16000); assert.ok(Math.abs(short.seconds - 0.5) < 0.05);
  const pad = new Float32Array(48000); pad.set(tone(1.5), 16000); assert.ok(Math.abs(speechOnly(pad).seconds - 1.5) < 0.05);
  const f = features(tone(1)); assert.equal(f.data.length, f.frames * 80); assert.ok(f.data.every(Number.isFinite));
});
