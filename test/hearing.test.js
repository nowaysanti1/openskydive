'use strict';
const test = require('node:test'), assert = require('node:assert'), { pickLang, echoes, looped } = require('../src/whisper'), { Conversation } = require('../src/conversation');
test('na dúvida fica a língua da conversa; inglês claro continua a ser inglês', () => {
  assert.equal(pickLang(-1.5, 'pt'), 'pt'); assert.equal(pickLang(-0.1, 'pt'), 'pt'); assert.equal(pickLang(-5, 'pt'), 'en'); assert.equal(pickLang(-0.1, 'en'), 'en'); assert.equal(pickLang(3, 'en'), 'pt'); assert.equal(pickLang(-0.1), 'en'); assert.equal(pickLang(0.1), 'pt');
});
test('o contexto repetido e as palavras presas não contam como fala', () => {
  assert.ok(echoes('A conversation about Chrome, Spotify,', 'en')); assert.ok(echoes('sobre o Chrome, o Spotify', 'pt')); assert.ok(!echoes('Abre o Bloco de Notas.', 'pt')); assert.ok(!echoes('Abre o Chrome', 'pt')); assert.ok(looped('O que é o que é o que é o que é o que é')); assert.ok(!looped('Que horas são?'));
});
function talk(replies, over = {}) {
  const asked = [], said = [], near = []; let i = 0;
  const c = new Conversation({ settings: () => ({ language: 'auto', wake: 'Jarvis', name: '', chat: {}, ...over }), provider: () => ({ chat: async function* ({ history }) { asked.push(history.at(-1).text ?? history.at(-1).content); yield { text: 'Está bem.' }; } }), tools: { definitions: [], cancel() {} }, transcribe: async (p, l, s, n) => { near.push(n); return replies[i++]; }, synthesize: async (t) => { said.push(t); return null; }, detectWake: async () => true, emit() {} });
  c.awake = true; return { c, asked, said, near };
}
const pcm = new Float32Array(32000);
test('percebeu mal: pede para repetir uma vez, em vez de responder a outra coisa', async () => {
  const { c, asked, said } = talk([{ text: 'What Maria Tassel did to her brother?', doubt: true }, { text: 'Outra coisa sem sentido', doubt: true }, { text: 'Que horas são?', doubt: false }]);
  await c.command(pcm); assert.equal(asked.length, 0); assert.match(said.join(), /Podes repetir/); await c.command(pcm); assert.equal(asked.length, 1, 'à segunda deixa a IA tentar'); await c.command(pcm); assert.equal(asked.length, 2);
});
test('dizer a frase de ativação e o pedido mal percebido também pede para repetir; ordens curtas e “para” nunca', async () => {
  const a = talk([{ text: 'Jarvis, que a nova sombra fechada', doubt: true }]); await a.c.command(pcm, 'Jarvis'); assert.equal(a.asked.length, 0); assert.match(a.said.join(), /repetir/);
  const b = talk([{ text: 'Sim, abre', doubt: true }, { text: 'Para!', doubt: true }]); await b.c.command(pcm); assert.equal(b.asked.length, 1); await b.c.command(pcm); assert.ok(!b.said.join().includes('repetir'));
  const always = talk([{ text: 'conversa de outra pessoa qualquer', doubt: true }], { wake: null }); await always.c.command(pcm); assert.ok(!always.said.join().includes('repetir'), 'sempre a ouvir: não anda a perguntar');
});
test('a língua da conversa passa ao reconhecimento, e o inglês deixa de contar passado um bocado', async () => {
  const { c, near } = talk(['what time is it now', 'e agora diz-me as horas', 'open the calculator please', 'olá']); await c.command(pcm); await c.command(pcm); await c.command(pcm); assert.deepEqual(near, ['pt', 'en', 'pt']); c.langAt -= 200_000; await c.command(pcm); assert.equal(near[3], 'pt'); Object.defineProperty(c, 'interpreting', { value: true }); assert.equal(c.near, null);
});

const { onlyName } = require('../src/wake'), { noGuess } = require('../src/text'), { statusOrder } = require('../src/pcstatus');
test('só o nome, mesmo mal escrito, é uma chamada e não um pedido', () => {
  for (const s of ['Javis.', 'Jarvis', 'Hey Jarvis!', 'Hey, Javis', 'Djarvis']) assert.ok(onlyName(s, 'Hey Jarvis'), s);
  for (const s of ['Eu já vi isso.', 'Já vi', 'Java', 'Sim', 'Jarvis, abre o Chrome', 'E as horas', '']) assert.ok(!onlyName(s, 'Hey Jarvis'), s);
});
test('chamado a meio da conversa: volta a ouvir, sem responder a palavras que não foram ditas', async () => {
  let score = true; const t = talk(['Eu já vi isso.', 'Eu já vi isso.', 'Javis.', 'Jarvis, fecha o Chrome', 'Que tal uma anedota das boas agora'], { wake: 'Hey Jarvis' }), woke = []; t.c.detectWake = async () => score; t.c.emit = (e) => { if (e === 'wake') woke.push(1); };
  const short = new Float32Array(20000); await t.c.command(short); assert.equal(t.asked.length, 0); assert.equal(woke.length, 1);
  score = false; await t.c.command(short); assert.equal(t.asked.length, 1, 'se o disse mesmo, responde'); await t.c.command(short); assert.equal(woke.length, 2); assert.equal(t.asked.length, 1);
  score = true; await t.c.command(short); assert.equal(t.asked.length, 2, 'com um pedido a seguir ao nome, faz o pedido'); await t.c.command(short); assert.equal(t.asked.length, 3); assert.equal(woke.length, 2);
});
const run = async (parts) => { let s = ''; for await (const ev of noGuess((async function* () { yield { by: 'x' }; for (const text of parts) yield { text }; yield { usage: 1 }; })())) s += ev.text || ''; return s; };
test('não diz em voz alta o que julga ter ouvido', async () => {
  assert.equal(await run(['"a cor" lik', 'ely "agora"', '. Olá, Rui. Estás a usar 74%.']), 'Olá, Rui. Estás a usar 74%.'); assert.equal(await run(['“a cor” provavelmente é “agora”. São duas.']), 'São duas.');
  for (const s of ['"Os Maias" é um romance de Eça de Queirós.', 'São nove horas.', '"Olá" em inglês é "hello".', '"Sim"', '"cat" means "gato" em inglês.'.replace('means', 'diz-se')]) assert.equal(await run([...s]), s, s);
});
test('a memória responde-se logo, mesmo com uma palavra trocada', () => { for (const s of ['Quanta memória está a ser usada agora?', 'Quanto memória está a ser usada a cor?', 'How much memory is being used right now?']) assert.deepEqual(statusOrder(s), { name: 'pc_status', input: { focus: 'memory' } }, s); assert.equal(statusOrder('Quanta memória livre devo ter para jogar Minecraft com amigos'), null); });
