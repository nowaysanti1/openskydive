'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Conversation } = require('../src/conversation'), { ScreenSplitter, isYesNo } = require('../src/text');
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
function rig({ reply = 'Amanhã há sol em Lisboa e chuva no Porto.', wake = null } = {}) {
  const events = [], said = [], asked = []; let heard = '';
  const c = new Conversation({ settings: () => ({ language: 'pt', wake, name: '', chat: {} }), provider: () => ({ chat: async function* ({ history }) { asked.push(history.at(-1).text); for (const x of [].concat(reply)) yield { text: x }; } }), tools: { definitions: [], beginTurn() {}, endTurn() {}, cancel() {} }, transcribe: async () => heard, detectWake: async () => false, synthesize: async (t) => { said.push(t); return { bytes: Buffer.alloc(1), rate: 1 }; }, emit: (type, data) => events.push([type, data]) });
  return { c, said, asked, of: (t) => events.filter((e) => e[0] === t).map((e) => e[1]), over: async (text, early = false) => { heard = text; c.onSpeechStart(); if (early) c.onEarly(new Float32Array(9)); await c.onUtterance(new Float32Array(30_000)); } };
}
test('falar por cima: um ruído ou o próprio eco não a calam', async () => {
  const { c, of, over, asked } = rig(); await c.onText('que tempo faz'); assert.equal(c.state, 'speaking');
  for (const x of ['', '...', 'amanhã há sol em Lisboa', 'há chuva no Porto']) await over(x, true); assert.equal(of('audio-stop').length, 0); assert.equal(c.state, 'speaking'); assert.equal(of('audio-duck').at(-1), '', 'volta ao volume normal'); assert.ok(of('audio-duck').includes('hold')); assert.equal(asked.length, 1);
  c.onSpeechStart(); c.onEarly(new Float32Array(9)); const first = c.onUtterance(new Float32Array(9)); c.onSpeechStart(); await first; assert.equal(of('audio-duck').at(-1), 'low', 'novo som enquanto verifica: continua baixinho'); await over('amanhã há sol em Lisboa'); assert.equal(of('audio-duck').at(-1), ''); assert.equal(of('audio-stop').length, 0);
  c.onPlaybackDone(); assert.equal(c.state, 'listening');
});
test('falar por cima: palavras da pessoa calam-na e são atendidas, mesmo “sim” e “para”', async () => {
  const a = rig(); await a.c.onText('x'); await a.over('E no domingo?'); assert.deepEqual(a.asked, ['x', 'E no domingo?']); assert.equal(a.of('audio-stop').length, 1);
  const b = rig({ reply: 'Queres que o abra? Diz sim ou não.' }); await b.c.onText('x'); await b.over('sim'); assert.deepEqual(b.asked, ['x', 'sim']); const s = rig({ reply: 'Diz para quando quiseres.' }); await s.c.onText('x'); await s.over('para'); assert.equal(s.asked.length, 1); assert.equal(s.c.state, 'listening');
});
test('falar por cima: acabou de tocar entretanto, atende na mesma; o fim da própria frase não conta', async () => {
  const { c, asked, over } = rig(); await c.onText('x'); c.onSpeechStart(); c.onPlaybackDone(); assert.equal(c.state, 'hearing'); await over('E no domingo?'); assert.equal(asked.length, 2); c.onPlaybackDone(); await over('chuva no Porto'); assert.equal(asked.length, 2); assert.equal(c.state, 'listening');
});
test('falar por cima: num PC lento continua baixinho, e sem o fim da fala não fica presa', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); const { c, of } = rig(); await c.onText('x'); let done; c.transcribe = () => new Promise((r) => { done = r; });
  c.onSpeechStart(); const u = c.onUtterance(new Float32Array(30_000)); assert.equal(of('audio-duck').at(-1), 'hold'); t.mock.timers.tick(2600); assert.equal(of('audio-duck').at(-1), 'low'); done('amanhã há sol em Lisboa'); await u; assert.equal(of('audio-duck').at(-1), ''); assert.equal(c.state, 'speaking');
  c.onSpeechStart(); c.onEarly(new Float32Array(9)); assert.equal(of('audio-duck').at(-1), 'hold'); t.mock.timers.tick(33_000); assert.equal(of('audio-duck').at(-1), ''); assert.equal(c.talking, false);
});
test('não percebeu: pergunta uma vez e não insiste; só se já estava a conversar', async () => {
  const { c, said, over } = rig({ wake: 'Jarvis' }); c.wake(); await over(''); assert.deepEqual(said, ['Não percebi. Podes repetir?']); c.onPlaybackDone(); await over('...'); assert.equal(said.length, 1); await over('que horas são'); c.onPlaybackDone(); await over(''); assert.equal(said.filter((x) => /Não percebi/.test(x)).length, 2);
  const f = rig(); await f.over(''); assert.equal(f.said.length, 0, 'sempre a ouvir: não responde a ruídos');
});
test('pormenores no ecrã: diz só o que está antes da linha ---', async () => {
  for (const reply of [['São três passos.\n---\n1. Liga\n2. Espera\n3. Abre'], [...'São três passos.\n---\n1. Liga\n2. Espera\n3. Abre'], ['São três passos.\n', '--', '-', '\n1. Liga\n2. Espera\n3. Abre']]) { const { c, said, of } = rig({ reply }); await c.onText('como faço'); assert.deepEqual(said, ['São três passos.']); assert.match(of('delta').join(''), /^São três passos\.\n+1\. Liga\n2\. Espera\n3\. Abre$/); }
  const { c, said, of } = rig({ reply: ['Bem-vindo - são 5', ' - ou 6.\n- Um traço', ' só'] }); await c.onText('x'); assert.equal(of('delta').join(''), 'Bem-vindo - são 5 - ou 6.\n- Um traço só'); const p = new ScreenSplitter(); p.push('a\n---'); assert.equal(p.flush(), ''); assert.ok(isYesNo('Sim, por favor.') && !isYesNo('sim abre o outro'));
});
