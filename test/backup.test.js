'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBackup, watched } = require('../src/backup');
const { spoken } = require('../src/trouble');
const { Conversation } = require('../src/conversation');
const { Config } = require('../src/config');
const { failure } = require('../src/providers/claudecode');
const { looped, windowFor } = require('../src/whisper');
const { shorten, shortenFile, isShort, proto } = require('../src/onnxshort');

const err = (code, more = {}) => Object.assign(new Error(code), { code, ...more });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function setup({ on = true, ready = true, online = true, fails = null, ...more } = {}) {
  let asked = 0, time = 0; const ran = [];
  const b = createBackup({ backup: () => ({ on, ready }), online: () => online, now: () => time, local: async function* () { yield { text: 'Do PC.' }; }, ...more });
  const provider = { async *chat() { asked++; if (fails) throw fails; yield { text: 'Da nuvem.' }; } };
  const ask = async (text, p = provider, id = 'groq', isLocal = false) => {
    const out = [];
    for await (const ev of b.chat(id, p, isLocal, { history: [{ role: 'user', text }], userLang: 'pt', runTool: async (n, i) => { ran.push([n, i]); return { text: 'ok', label: i.name || 'x' }; } })) out.push(ev);
    return out;
  };
  return { b, ask, ran, asked: () => asked, tick: (ms) => { time += ms; } };
}
const by = (out) => out.map((e) => e.by).filter(Boolean), said = (out) => out.map((e) => e.text || '').join('');

test('reserva: se tudo corre bem não muda nada e diz que IA respondeu', async () => {
  const out = await setup().ask('conta uma história');
  assert.deepEqual(by(out), ['groq']); assert.equal(said(out), 'Da nuvem.');
});
test('reserva: no limite passa para a IA deste PC, avisa, e não insiste até passar o tempo', async () => {
  const s = setup({ fails: err('ratelimit', { wait: 30 }) });
  const out = await s.ask('conta uma história');
  assert.deepEqual(by(out), ['local']); assert.equal(said(out), 'Do PC.');
  assert.deepEqual(out[0].fallback, { from: 'groq', code: 'ratelimit' }); assert.match(out[0].say.pt, /limite.*IA deste PC/);
  await s.ask('conta outra'); assert.equal(s.asked(), 1);
  s.tick(31_000); await s.ask('conta outra'); assert.equal(s.asked(), 2);
});
test('reserva: desligada, explica o erro e diz se a IA deste PC podia ajudar', async () => {
  await assert.rejects(setup({ on: false, fails: err('network') }).ask('conta uma história'), (e) => e.code === 'network' && e.offer === true);
  await assert.rejects(setup({ on: true, ready: false, fails: err('network') }).ask('conta uma história'), (e) => e.code === 'network' && !e.offer);
});
test('reserva: sem internet nem chega a pedir, e as ordens simples continuam a funcionar com a opção desligada', async () => {
  const s = setup({ on: false, online: false });
  const out = await s.ask('abre o Spotify');
  assert.deepEqual(by(out), ['commands']); assert.deepEqual(s.ran, [['open_app', { name: 'Spotify' }]]); assert.equal(s.asked(), 0);
  await assert.rejects(s.ask('conta uma história'), { code: 'network' });
});
test('reserva: se já começou a responder, não repete o pedido noutra IA', async () => {
  const s = setup();
  await assert.rejects(s.ask('abre o Spotify', { async *chat() { yield { break: true }; throw err('network'); } }), { code: 'network' });
  assert.deepEqual(s.ran, []);
  await assert.rejects(s.ask('conta', { async *chat() { throw err('refusal'); } }), { code: 'refusal' }); // uma recusa não se contorna
});
test('reserva: com a IA deste PC escolhida, nunca vai à internet', async () => {
  const out = await setup({ online: false }).ask('conta', { async *chat() { yield { text: 'Do PC.' }; } }, 'openskydive', true);
  assert.deepEqual(by(out), ['local']);
});
test('vigia: desiste de uma IA calada, mas espera enquanto uma ação decorre', async () => {
  const all = async (it) => { const o = []; for await (const v of it) o.push(v); return o; };
  let aborted = false;
  const stuck = async function* (signal) { await new Promise((r) => signal.addEventListener('abort', () => { aborted = true; r(); })); };
  await assert.rejects(all(watched(stuck, null, () => false, 40, 40)), { code: 'timeout' }); assert.ok(aborted);
  const slow = async function* () { await sleep(120); yield 1; };
  assert.deepEqual(await all(watched(slow, null, () => true, 40, 40)), [1]);
  const ctl = new AbortController(); setTimeout(() => ctl.abort(), 20);
  assert.deepEqual(await all(watched(stuck, ctl.signal, () => false, 5000, 5000)), []);
});
test('erros ditos em voz alta: simples, sem código, e com o tempo de espera', () => {
  assert.equal(spoken(err('ratelimit', { wait: 45 }), 'groq').pt, 'O Groq chegou ao limite de pedidos. Tenta daqui a 45 segundos.');
  assert.match(spoken(err('network'), 'claudecode', false).pt, /sem internet.*abrir programas/);
  assert.doesNotMatch(spoken(new Error('ECONNRESET 0x80'), 'groq').pt, /ECONN|0x/);
});
test('Claude Code: percebe o que falhou', () => {
  assert.equal(failure('API Error: Request rejected (429)', 429), 'ratelimit');
  assert.equal(failure("You've hit your session limit · resets 3pm"), 'ratelimit');
  assert.equal(failure('API Error: Connection error.', null), 'network');
  assert.equal(failure('Not logged in · Please run /login'), 'notloggedin');
  assert.equal(failure('qualquer coisa'), 'other');
});
test('definições antigas: a opção "sem internet" passa a valer para todas as IAs e nada se perde', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-'));
  const load = (o) => { fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(o)); return new Config(dir, {}).data; };
  const old = load({ provider: 'groq', keys: { groq: 'cifrada' }, skydive: { engine: 'groq', model: 'qwen3.5:2b', offline: true, tested: { 'qwen3.5:2b': { reply: 7 } } } });
  assert.equal(old.fallback, true); assert.equal(old.keys.groq, 'cifrada'); assert.equal(old.skydive.tested['qwen3.5:2b'].reply, 7);
  assert.equal(load({ provider: 'groq' }).fallback, false); assert.equal(load({ fallback: false, skydive: { offline: true, tested: {} } }).fallback, false);
  fs.rmSync(dir, { recursive: true });
});

/* ---------- ouvir em avanço ---------- */
function ears({ called = [true], text = 'abre o X', ...over } = {}) {
  const log = []; let checks = 0, full = 0, ahead = 0;
  const c = new Conversation({
    settings: () => ({ language: 'pt', wake: 'Hey Jarvis', chat: {} }), provider: () => ({ async *chat() { yield { by: 'groq' }; yield { text: 'Feito, já está.' }; } }), tools: { definitions: [], runTool: async () => ({ text: '' }) },
    transcribe: async () => { full++; return text; }, hearAhead: async () => { ahead++; await sleep(10); return text; }, synthesize: async (t) => t,
    detectWake: async () => { checks++; await sleep(5); return called.length > 1 ? called.shift() : called[0]; }, emit: (t, d) => log.push([t, d]), awakeMs: 60, ...over });
  c.sleep();
  return { c, log, said: () => log.filter((e) => e[0] === 'user').map((e) => e[1]), n: () => ({ checks, full, ahead }) };
}
const pcm = new Float32Array(1);
test('avanço: chamado no início, transcrito na pausa: não repete trabalho', async () => {
  const { c, said, n, log } = ears({ text: 'Hey Jarvis, abre o X' });
  c.onSpeechStart(); c.onEarly(pcm); await sleep(15);
  assert.equal(c.state, 'hearing'); assert.ok(!log.some((e) => e[0] === 'wake'), 'o sinal sonoro só toca no fim da frase');
  c.onPause(pcm); await sleep(5); await c.onUtterance(pcm, true); await sleep(30);
  assert.deepEqual(said(), ['abre o X']); assert.deepEqual(n(), { checks: 1, full: 0, ahead: 1 });
  assert.deepEqual(log.filter((e) => e[0] === 'by').map((e) => e[1]), ['groq']);
});
test('avanço: pausa enganosa, volta a falar: conta a frase toda', async () => {
  const { c, said } = ears({ hearAhead: async (p, l, signal) => { await sleep(10); return signal.aborted ? '' : p.length === 1 ? 'Hey Jarvis abre' : 'Hey Jarvis, abre o Chrome'; } });
  const whole = new Float32Array(2);
  c.onSpeechStart(); c.onPause(pcm); await sleep(8); c.onPause(whole); await c.onUtterance(whole, true); await sleep(40);
  assert.deepEqual(said(), ['abre o Chrome']);
});
test('avanço: sem ser chamado não transcreve nada', async () => {
  const { c, said, n } = ears({ called: [false] });
  c.onSpeechStart(); c.onEarly(pcm); c.onPause(pcm); await c.onUtterance(pcm, true); await sleep(20);
  assert.deepEqual(said(), []); assert.equal(n().full + n().ahead, 0); assert.equal(c.state, 'waiting');
});
test('avanço: frase cortada aos 28 s volta a ser transcrita inteira', async () => {
  const { c, n } = ears(); c.wake();
  c.onSpeechStart(); c.onPause(pcm); await sleep(2); await c.onUtterance(pcm, false); await sleep(10);
  assert.equal(n().full, 1);
});
test('avanço: uma chamada ou pausa a meio deita tudo fora', async () => {
  const { c, said } = ears();
  c.onSpeechStart(); c.onEarly(pcm); c.onPause(pcm); c.hush(); await sleep(30);
  assert.deepEqual(said(), []); assert.equal(c.state, 'waiting');
});
test('falha: diz em voz alta o que se passou, e em silêncio só escreve', async () => {
  const { c, log } = ears({ provider: () => ({ async *chat() { throw err('timeout'); } }), explain: () => ({ pt: 'Demorou.', en: 'Late.' }) });
  await c.onText('olá'); assert.deepEqual(log.filter((e) => e[0] === 'audio').map((e) => e[1]), ['Demorou.']); assert.equal(c.state, 'speaking');
  const q = ears({ provider: () => ({ async *chat() { throw err('timeout'); } }), explain: () => ({ pt: 'Demorou.', en: 'Late.' }), synthesize: async () => null });
  await q.c.onText('olá'); assert.ok(q.log.some((e) => e[0] === 'error')); assert.equal(q.c.state, 'waiting');
});

/* ---------- reconhecimento de fala mais rápido ---------- */
test('fala: janela com folga, e deteta quando fica a repetir', () => {
  assert.equal(windowFor(2), 10); assert.equal(windowFor(12), 13.5);
  assert.ok(looped('Obrigado. Obrigado. Obrigado. Obrigado. Obrigado.')); assert.ok(looped('que horas são? '.repeat(6)));
  for (const t of ['não não não', 'Que tempo faz amanhã no Porto?', 'muito muito bem', '1 000 000 euros']) assert.ok(!looped(t), t);
});
test('fala: o modelo mudado dá o mesmo resultado e passa a aceitar sons curtos', async () => {
  const ort = require('onnxruntime-node'), { field, text, number, node } = proto;
  const info = (name, dims) => Buffer.concat([text(1, name), field(2, field(1, Buffer.concat([number(1, 1), field(2, Buffer.concat(dims.map((d) => field(1, typeof d === 'number' ? number(1, d) : text(2, d)))))])))]);
  const pos = Float32Array.from({ length: 12 }, (_, i) => i * 10);
  const graph = Buffer.concat([field(1, node('Add', ['x', 'enc.embed_positions.weight'], 'y')), text(2, 'g'), field(5, Buffer.concat([number(1, 6), number(1, 2), number(2, 1), text(8, 'enc.embed_positions.weight'), field(9, Buffer.from(pos.buffer))])), field(11, info('x', ['lote', 'comprimento', 2])), field(12, info('y', ['lote', 'comprimento', 2]))]);
  const model = Buffer.concat([number(1, 8), field(7, graph), field(8, number(2, 17))]);
  const run = async (m, n) => { const s = await ort.InferenceSession.create(m, { logSeverityLevel: 4 }); return [...(await s.run({ x: new ort.Tensor('float32', new Float32Array(n * 2).fill(1), [1, n, 2]) })).y.data]; };
  const out = shorten(model);
  assert.deepEqual(await run(out, 6), await run(model, 6));
  await assert.rejects(run(model, 3)); assert.deepEqual(await run(out, 3), [1, 11, 21, 31, 41, 51]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-')), f = path.join(dir, 'm.onnx');
  fs.writeFileSync(f, model); assert.equal(isShort(f), false); assert.equal(shortenFile(f), true); assert.equal(isShort(f), true);
  const size = fs.statSync(f).size; assert.equal(shortenFile(f), true); assert.equal(fs.statSync(f).size, size);
  fs.writeFileSync(f, 'estragado'); assert.equal(shortenFile(f), false); assert.equal(fs.readFileSync(f, 'utf8'), 'estragado');
  fs.rmSync(dir, { recursive: true });
});
