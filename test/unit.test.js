'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Segmenter } = require('../src/vad');
const { detectLang, forSpeech, SentenceSplitter, isNoise, encodeWav } = require('../src/text');
const { findApp, webUrl, createTools } = require('../src/tools');
const { Conversation } = require('../src/conversation');
const { startMcp } = require('../src/mcp');
const { classify, sse } = require('../src/providers/http');

const run = (seg, prob, n) => { for (let i = 0; i < n; i++) seg.push(new Float32Array(512).fill(prob), prob); };

test('VAD: uma frase dá um início e um fim, com pré-gravação', () => {
  const ev = [];
  const s = new Segmenter((t, pcm) => ev.push([t, pcm?.length]));
  run(s, 0.05, 40); run(s, 0.9, 30); run(s, 0.05, 40);
  assert.deepEqual(ev.map((e) => e[0]), ['start', 'pause', 'end']);
  assert.equal(ev[1][1], (10 + 30 + 10) * 512); assert.equal(ev[2][1], (10 + 30 + 22) * 512);
});
test('VAD: estalidos curtos são ignorados e uma pausa curta não corta a frase', () => {
  const ev = [];
  const s = new Segmenter((t) => ev.push(t));
  for (let i = 0; i < 5; i++) { run(s, 0.9, 2); run(s, 0.05, 5); }
  assert.deepEqual(ev, []);
  run(s, 0.9, 10); run(s, 0.05, 15); run(s, 0.9, 10); run(s, 0.05, 22);
  assert.deepEqual(ev, ['start', 'pause', 'pause', 'end']); // a primeira pausa foi engano
});
test('VAD: enquanto o assistente fala exige voz mais clara', () => {
  const ev = [];
  const s = new Segmenter((t) => ev.push(t));
  s.guarded = true;
  run(s, 0.6, 30); assert.deepEqual(ev, []);
  run(s, 0.95, 9); assert.deepEqual(ev, ['start']);
});
test('VAD: corta aos 28 segundos', () => {
  const ev = [];
  const s = new Segmenter((t, p, calm) => ev.push([t, p?.length, calm]));
  run(s, 0.9, 875);
  assert.deepEqual(ev.map((e) => e[0]), ['start', 'early', 'end']); assert.ok(ev[2][1] <= 30 * 16000); assert.equal(ev[2][2], false);
});

test('deteta a língua frase a frase', () => {
  assert.equal(detectLang('Claro, já abri a calculadora.'), 'pt');
  assert.equal(detectLang('Sure, I opened the calculator for you.'), 'en');
  assert.equal(detectLang('Spotify', 'en'), 'en');
});
test('divide frases à medida que chegam sem partir números nem abreviaturas', () => {
  const s = new SentenceSplitter();
  const out = [];
  for (const c of 'O Dr. Costa mede 1.80 metros de altura. Queres saber mais? Diz-me') out.push(...s.push(c));
  out.push(...s.flush());
  assert.deepEqual(out, ['O Dr. Costa mede 1.80 metros de altura.', 'Queres saber mais?', 'Diz-me']);
});
test('limpa markdown e ligações antes de falar', () => {
  assert.equal(forSpeech('**Lisboa** tem sol ([ipma.pt](https://ipma.pt/x)).'), 'Lisboa tem sol .'.replace(' .', ' .'));
  assert.ok(isNoise('[Música]')); assert.ok(isNoise('...')); assert.ok(!isNoise('Olá'));
});
test('WAV tem cabeçalho correto', () => {
  const w = encodeWav(new Float32Array([0, 1, -1]));
  assert.equal(w.length, 50); assert.equal(w.readUInt32LE(24), 16000); assert.equal(w.readInt16LE(46), 32767);
});

test('encontra apps sem acentos e ignora desinstaladores', () => {
  const apps = [{ name: 'Uninstall Spotify', id: 'u' }, { name: 'Spotify', id: 's' }, { name: 'Definições', id: 'd' }, { name: 'Google Chrome', id: 'c' }];
  assert.equal(findApp(apps, 'spotify').id, 's');
  assert.equal(findApp(apps, 'definicoes').id, 'd');
  assert.equal(findApp(apps, 'chrome').id, 'c');
  assert.equal(findApp(apps, 'xyz'), null);
});
test('só abre endereços web', async () => {
  assert.equal(webUrl('youtube.com'), 'https://youtube.com/');
  assert.equal(webUrl('localhost:3000'), 'https://localhost:3000/');
  for (const bad of ['file:///C:/x.exe', 'ms-settings:', 'javascript:alert(1)']) assert.throws(() => webUrl(bad));
  const opened = [];
  const t = createTools({ helper: {}, openExternal: async (u) => opened.push(u), onAction() {} });
  assert.equal((await t.runTool('open_website', { url: 'file:///C:/x' })).error, true);
  assert.equal((await t.runTool('constructor', {})).error, true);
  assert.deepEqual(opened, []);
});

test('classifica erros das chaves', () => {
  assert.equal(classify(400, 'API key not valid. Please pass a valid API key.'), 'invalid');
  assert.equal(classify(400, 'Incorrect API key provided.'), 'invalid');
  assert.equal(classify(429, '{"code":"insufficient_quota"}'), 'nocredit');
  assert.equal(classify(429, 'slow down'), 'ratelimit');
});
test('lê SSE partido em bocados', async () => {
  const enc = new TextEncoder();
  const body = (async function* () { for (const s of ['data: {"a"', ':1}\r\n\r\nda', 'ta: {"a":2}\n\ndata: [DONE]\n\n']) yield enc.encode(s); })();
  const got = []; for await (const x of sse({ body })) got.push(x.a);
  assert.deepEqual(got, [1, 2]);
});

test('MCP exige senha e executa ferramentas', async () => {
  const m = await startMcp({ definitions: [{ name: 'x', description: 'd', parameters: {} }], runTool: async (n) => ({ text: `fiz ${n}` }) });
  const post = (headers, b) => fetch(m.config.url, { method: 'POST', headers, body: JSON.stringify(b) });
  assert.equal((await post({}, {})).status, 401);
  const r = await (await post(m.config.headers, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'x' } })).json();
  assert.equal(r.result.content[0].text, 'fiz x');
  m.close();
});

function convo(chat, over = {}) {
  const log = [];
  const c = new Conversation({
    settings: () => ({ language: 'auto', chat: {} }), provider: () => ({ chat }),
    tools: { definitions: [], runTool: async () => ({ text: 'Opened X', label: 'X' }) },
    transcribe: async () => 'Que horas são?', synthesize: async (t, l) => `${l}:${t}`,
    emit: (t, d) => log.push([t, d]), ...over,
  });
  return { c, log, of: (t) => log.filter((e) => e[0] === t).map((e) => e[1]) };
}
test('conversa: fala por ordem e na língua de cada frase', async () => {
  const { c, of } = convo(async function* () { yield { text: 'Já abri a calculadora. ' }; yield { text: 'What else do you need?' }; },
    { synthesize: async (t, l) => { if (l === 'pt') await new Promise((r) => setTimeout(r, 30)); return `${l}:${t}`; } });
  await c.onUtterance(new Float32Array(1));
  assert.deepEqual(of('audio'), ['pt:Já abri a calculadora.', 'en:What else do you need?']);
  assert.equal(c.state, 'speaking');
  c.onPlaybackDone();
  assert.equal(c.state, 'listening');
  assert.deepEqual(c.history.map((m) => m.role), ['user', 'assistant']);
});
test('conversa: falar por cima interrompe e fica registado o que já foi feito', async () => {
  let release;
  const { c, of } = convo(async function* ({ runTool }) {
    yield { text: 'Vou abrir isso agora mesmo. ' }; await runTool('open_app', {});
    await new Promise((r) => { release = r; }); yield { text: 'Nunca dito.' };
  }, { transcribe: async () => 'para' });
  const p = c.onText('abre o X');
  await new Promise((r) => setTimeout(r, 20));
  c.onSpeechStart(); assert.equal(of('audio-stop').length, 0, 'primeiro só baixa a voz'); assert.deepEqual(of('audio-duck'), ['low']);
  await c.onUtterance(new Float32Array(1)); release(); await p;
  assert.equal(of('audio-stop').length, 1); assert.equal(c.state, 'listening');
  assert.equal(c.history[1].text, 'Vou abrir isso agora mesmo. [interrupted] [Opened X]');
});
test('conversa: erro do fornecedor aparece e volta a ouvir', async () => {
  const { c, of } = convo(async function* () { throw Object.assign(new Error('x'), { code: 'invalid' }); });
  await c.onText('olá');
  assert.equal(of('error')[0].code, 'invalid'); assert.equal(c.state, 'listening');
});
test('conversa: ruído enquanto pensa não apaga a resposta, mas palavras trocam o pedido', async () => {
  let heard = '...', release;
  const { c, of } = convo(async function* ({ history, signal }) {
    if (history.at(-1).text === 'segundo') { yield { text: 'Resposta dois.' }; return; }
    await new Promise((r) => { release = r; signal.addEventListener('abort', r); }); if (!signal.aborted) yield { text: 'Resposta um.' };
  }, { transcribe: async () => heard });
  const p = c.onText('primeiro');
  c.onSpeechStart(); await c.onUtterance(new Float32Array(1));
  release(); await p;
  assert.deepEqual(of('audio'), ['pt:Resposta um.']);
  c.onPlaybackDone(); heard = 'segundo';
  const q = c.onText('primeiro'); c.onSpeechStart(); await c.onUtterance(new Float32Array(1)); await q;
  assert.deepEqual(of('audio'), ['pt:Resposta um.', 'pt:Resposta dois.']);
});

test('ruído forte: voz perto passa, voz ao longe conta como silêncio', () => {
  const { NEAR, VOICE, loudness } = require('../src/vad'), at = (v) => new Float32Array(512).fill(v), got = [];
  const s = new Segmenter((t, p) => got.push([t, p?.length / 512])); s.near = NEAR;
  for (let i = 0; i < 60; i++) s.push(at(VOICE * 0.25), 0.99); assert.equal(got.length, 0);
  for (let i = 0; i < 30; i++) s.push(at(i % 4 ? VOICE : VOICE * 0.1), 0.99); // as pausas curtas da fala não a cortam
  for (let i = 0; i < 60; i++) s.push(at(VOICE * 0.25), 0.99); // o filme continua, mas a frase acaba
  assert.deepEqual(got.map((g) => g[0]).filter((t) => t !== 'pause'), ['start', 'end']); assert.ok(got.at(-1)[1] < 75);
  const pcm = new Float32Array(5120); pcm.fill(0.1, 0, 2560); assert.ok(Math.abs(loudness(pcm) - 0.1) < 1e-6); assert.equal(loudness(new Float32Array(100)), 0);
});
