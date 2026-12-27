'use strict';
// Cria test/audio/filme.wav (música e uma voz ao longe, com uma frase da pessoa por cima), voz.wav, aprender.wav e conversa.wav, com as vozes do Windows. Não vão no repositório. Uso: node test/make-film.js
const fs = require('node:fs'), path = require('node:path');
const { WinHelper } = require('../src/winhelper'), { encodeWav } = require('../src/text'), { loudness, VOICE } = require('../src/vad'), { phrases } = require('../src/known');
const h = new WinHelper(), RATE = 16000;
async function say(voice, text) {
  const b = Buffer.from(await h.call('tts', { voice, text, rate: 1 }), 'base64'), rate = b.readUInt32LE(24), n = (b.length - 44) >> 1;
  return Float32Array.from({ length: Math.floor((n * RATE) / rate) }, (_, i) => b.readInt16LE(44 + 2 * Math.floor((i * rate) / RATE)) / 32768);
}
const at = (x, db) => { const g = (VOICE / loudness(x)) * 10 ** (db / 20); return x.map((v) => v * g); };
function music(n) {
  const o = new Float32Array(n), chords = [[220, 277, 330], [196, 247, 294], [175, 220, 262], [165, 208, 247]];
  for (let i = 0; i < n; i++) for (const f of chords[Math.floor(i / RATE) % 4]) for (let q = 1; q < 5; q++) o[i] += (Math.sin((2 * Math.PI * f * q * i) / RATE) / q) * Math.exp(-(i % 8000) / 5000);
  return o;
}
(async () => {
  const v = await h.call('voices'), pt = v.find((x) => x.lang === 'pt-PT').id, en = v.find((x) => x.lang === 'en-US').id;
  const actor = at(await say(en, 'He told me the old house was empty, but I heard somebody walking upstairs all night long. We should leave before the morning comes.'), -13);
  const me = at(await say(pt, 'Que tempo faz hoje em Lisboa?'), 0), n = 30 * RATE, film = at(music(n), -20);
  for (let i = 0; i < n; i++) film[i] += actor[i % (actor.length + 9000)] || 0;
  me.forEach((x, i) => { film[12 * RATE + i] += x; });
  const long = at(await say(pt, 'Olá, estou a falar à distância do costume para a aplicação aprender o volume da minha voz, sem mais nada a tocar.'), -8);
  const dir = path.join(__dirname, 'audio'); fs.mkdirSync(dir, { recursive: true });
  // Vozes conhecidas: as frases a ler, e uma conversa em que outra pessoa fala mais do que quem a app conhece.
  const quiet = (s) => Float32Array.from({ length: s * RATE }, () => (Math.random() - 0.5) * 0.0006), join = (l) => { const o = new Float32Array(l.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of l) { o.set(x, p); p += x.length; } return o; };
  const read = [quiet(2)]; for (const p of phrases(null)) read.push(at(await say(pt, p.text), 0), quiet(2.5));
  const other = at(await say(en, 'I think we should order some pizza tonight and then watch another movie together with everybody in the living room.'), 0);
  fs.writeFileSync(path.join(dir, 'aprender.wav'), encodeWav(join(read)));
  fs.writeFileSync(path.join(dir, 'conversa.wav'), encodeWav(join([quiet(2), other, quiet(3), me, quiet(4), at(await say(pt, 'Pode ser.'), 0), quiet(3), other, quiet(3)])));
  fs.writeFileSync(path.join(dir, 'filme.wav'), encodeWav(film)); fs.writeFileSync(path.join(dir, 'voz.wav'), encodeWav(long));
  console.log('frase de', (me.length / RATE).toFixed(1), 's; voz de', (long.length / RATE).toFixed(1), 's'); h.stop();
})();
