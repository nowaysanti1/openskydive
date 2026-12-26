'use strict';
// Cria test/audio/chamada.wav com as vozes do Windows (não vai no repositório). Precisa de vozes em pt-PT e en-US. Uso: node test/make-audio.js
const fs = require('node:fs'), path = require('node:path');
const { WinHelper } = require('../src/winhelper'), { encodeWav } = require('../src/text');
const h = new WinHelper(), quiet = (s) => new Float32Array(Math.floor(s * 16000));
async function say(voice, text) {
  const b = Buffer.from(await h.call('tts', { voice, text, rate: 1 }), 'base64'), rate = b.readUInt32LE(24), n = (b.length - 44) >> 1;
  const x = Float32Array.from({ length: Math.floor((n * 16000) / rate) }, (_, i) => b.readInt16LE(44 + 2 * Math.floor((i * rate) / 16000)) / 32768);
  let a = 0, z = x.length - 1;
  while (a < z && Math.abs(x[a]) < 0.01) a++;
  while (z > a && Math.abs(x[z]) < 0.01) z--;
  return x.slice(a, z + 1);
}
(async () => {
  const v = await h.call('voices'), pt = v.find((x) => x.lang === 'pt-PT').id, en = v.find((x) => x.lang === 'en-US').id;
  const parts = [quiet(6), await say(pt, 'Vou abrir a janela do quarto.'), quiet(3), await say(en, 'Hey Open Skydive,'), quiet(0.25), await say(pt, 'abre o Bloco de Notas e diz-me que horas são.'), quiet(70)];
  const all = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  fs.mkdirSync(path.join(__dirname, 'audio'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'audio', 'chamada.wav'), encodeWav(all));
  h.stop();
})();
