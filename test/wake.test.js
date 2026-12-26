'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { stripWake, activePhrase, cleanPhrase } = require('../src/wake');
const { Conversation } = require('../src/conversation');
const { ownersOf } = require('../src/providers');
const { findApp } = require('../src/tools');

test('tira a chamada mesmo mal transcrita', () => {
  for (const [t, p, want] of [
    ['Hey Jarvis, abre o Spotify.', 'Hey Jarvis', 'abre o Spotify.'], ['Ei Jarbis abre o Spotify', 'Hey Jarvis', 'abre o Spotify'],
    ['Hey Open Sky Dive, que horas são?', 'Hey OpenSkydive', 'que horas são?'], ['Ei, open skaidaive. Abre o Chrome.', 'Hey OpenSkydive', 'Abre o Chrome.'],
    ['Hey batata, abre a calculadora', 'Hey batata', 'abre a calculadora'], ['Hey ghost.', 'Hey ghost', ''],
    ['Que horas são em Lisboa?', 'Hey Jarvis', null], ['Vou abrir a janela', 'Hey OpenSkydive', null],
  ]) assert.equal(stripWake(t, p), want, t);
});
test('frase ativa e frase personalizada', () => {
  assert.equal(activePhrase({ wakeMode: 'always', wakeWord: 'jarvis' }), null);
  assert.equal(activePhrase({ wakeMode: 'wake', wakeWord: 'custom', wakeCustom: 'Hey ghost' }), 'Hey ghost');
  assert.equal(cleanPhrase('  hey   <batata>! '), 'hey batata'); assert.equal(cleanPhrase('hey'), null);
});
test('reconhece de que serviço é a chave', () => {
  assert.deepEqual(ownersOf('gsk_x'), ['groq', 'openskydive']); assert.deepEqual(ownersOf('xai-x'), ['grok']);
  assert.deepEqual(ownersOf('sk-ant-x'), ['claude', 'claudecode']); assert.deepEqual(ownersOf('sk-proj'), ['openai']); assert.equal(ownersOf('zzz'), null);
});
test('Notepad encontra o Bloco de notas', () => assert.equal(findApp([{ name: 'Bloco de notas', id: 'n' }], 'Notepad').id, 'n'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function make({ heard, called = true, awakeMs = 60 }) {
  const log = [];
  const c = new Conversation({
    settings: () => ({ language: 'pt', wake: 'Hey Jarvis', chat: {} }), provider: () => ({ async *chat() { yield { text: 'Feito, já está.' }; } }),
    tools: { definitions: [], runTool: async () => ({ text: '' }) }, transcribe: async () => heard.shift(), synthesize: async (t) => t,
    detectWake: async () => { await sleep(10); return called; }, emit: (t, d) => log.push([t, d]), awakeMs,
  });
  c.sleep();
  return { c, log, said: () => log.filter((e) => e[0] === 'user').map((e) => e[1]) };
}
const say = async (c) => { c.onSpeechStart(); await c.onUtterance(new Float32Array(1)); await sleep(20); };

test('a dormir ignora tudo o que não for a chamada e não transcreve', async () => {
  const heard = ['x']; const { c, said } = make({ heard, called: false });
  await say(c);
  assert.deepEqual(said(), []); assert.equal(heard.length, 1); assert.equal(c.state, 'waiting');
});
test('chamada e pedido na mesma frase, depois continua acordado e adormece', async () => {
  const { c, said } = make({ heard: ['Hey Jarvis, abre o Spotify', 'e agora o Chrome'] });
  await say(c);
  assert.deepEqual(said(), ['abre o Spotify']); assert.equal(c.state, 'speaking');
  c.onPlaybackDone(); assert.equal(c.state, 'listening');
  await say(c); assert.equal(said()[1], 'e agora o Chrome');
  c.onPlaybackDone(); await sleep(90);
  assert.equal(c.state, 'waiting');
});
test('chamada sozinha, pausa e só depois o pedido', async () => {
  const { c, said } = make({ heard: ['Hey Jarvis.', 'que horas são'], awakeMs: 200 });
  await say(c); assert.deepEqual(said(), []); assert.equal(c.state, 'listening');
  await say(c); assert.deepEqual(said(), ['que horas são']);
});
test('o pedido dito enquanto a chamada ainda é verificada não se perde', async () => {
  const { c, said } = make({ heard: ['Hey Jarvis', 'abre o Chrome'], awakeMs: 200 });
  c.onSpeechStart(); c.onUtterance(new Float32Array(1)); c.onSpeechStart(); c.onUtterance(new Float32Array(1));
  await sleep(80); assert.deepEqual(said(), ['abre o Chrome']);
});
test('desligar o microfone cancela a verificação em curso', async () => {
  const { c, log } = make({ heard: ['Hey Jarvis'] });
  c.onSpeechStart(); const p = c.onUtterance(new Float32Array(1)); c.sleep(); await p;
  assert.ok(!log.some((e) => e[0] === 'wake'));
});
