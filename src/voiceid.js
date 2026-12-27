'use strict';
// Compara vozes neste PC. De cada fala tira 256 números (a "impressão"), que não dão para voltar a ouvir a voz.
const RATE = 16000, WIN = 400, HOP = 160, FFT = 512, MELS = 80;
const mel = (f) => 1127 * Math.log(1 + f / 700);
const window_ = Float64Array.from({ length: WIN }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (WIN - 1)));
const banks = (() => {
  const lo = mel(20), step = (mel(RATE / 2) - lo) / (MELS + 1), out = [];
  for (let m = 0; m < MELS; m++) {
    const a = lo + m * step, b = a + step, c = b + step, w = [];
    for (let k = 0; k < FFT / 2; k++) { const f = mel((k * RATE) / FFT); if (f > a && f < c) w.push([k, f <= b ? (f - a) / step : (c - f) / step]); }
    out.push(w);
  }
  return out;
})();
const cos = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / FFT)), sin = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / FFT));
function fft(re, im) {
  for (let i = 1, j = 0; i < FFT; i++) { let bit = FFT >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let n = 2; n <= FFT; n <<= 1) for (let i = 0; i < FFT; i += n) for (let k = 0; k < n / 2; k++) {
    const t = (k * FFT) / n, p = i + k, q = p + n / 2, x = re[q] * cos[t] + im[q] * sin[t], y = im[q] * cos[t] - re[q] * sin[t];
    re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
  }
}
// As mesmas contas com que o modelo foi treinado (fbank do Kaldi, 80 bandas, sem a média).
function features(pcm) {
  const frames = 1 + Math.floor((pcm.length - WIN) / HOP); if (frames < 1) return null;
  const out = new Float32Array(frames * MELS), re = new Float64Array(FFT), im = new Float64Array(FFT), mean = new Float64Array(MELS);
  for (let t = 0; t < frames; t++) {
    re.fill(0); im.fill(0); let dc = 0;
    for (let i = 0; i < WIN; i++) dc += pcm[t * HOP + i]; dc /= WIN;
    for (let i = WIN - 1; i >= 0; i--) { const v = pcm[t * HOP + i] - dc, before = pcm[t * HOP + Math.max(0, i - 1)] - dc; re[i] = (v - 0.97 * before) * 32768 * window_[i]; }
    fft(re, im);
    for (let m = 0; m < MELS; m++) { let e = 0; for (const [k, w] of banks[m]) e += w * (re[k] * re[k] + im[k] * im[k]); mean[m] += out[t * MELS + m] = Math.log(Math.max(e, 1.1920929e-7)); }
  }
  for (let t = 0; t < frames; t++) for (let m = 0; m < MELS; m++) out[t * MELS + m] -= mean[m] / frames;
  return { data: out, frames };
}
const unit = (v) => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Float32Array.from(v, (x) => x / s); };
const alike = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }; // -1 a 1
function average(list) { const o = new Float64Array(list[0].length); for (const v of list) for (let i = 0; i < o.length; i++) o[i] += v[i]; return unit(o); }

// Só a parte falada. Uma palavra curta repete-se até um segundo, senão o modelo não tem por onde comparar.
function speechOnly(pcm) {
  const F = 320, level = []; let top = 0;
  for (let i = 0; i + F <= pcm.length; i += F) { let s = 0; for (let k = 0; k < F; k++) s += pcm[i + k] ** 2; s = Math.sqrt(s / F); level.push(s); top = Math.max(top, s); }
  const keep = level.flatMap((v, i) => (v > top * 0.05 ? [i] : [])), out = new Float32Array(keep.length * F);
  keep.forEach((i, k) => out.set(pcm.subarray(i * F, i * F + F), k * F));
  if (out.length < RATE * 0.2) return null;
  const seconds = out.length / RATE;
  return { seconds, pcm: out.length >= RATE ? out : Float32Array.from({ length: RATE }, (_, i) => out[i % out.length]) };
}

async function createVoiceId(ort, modelPath) {
  const session = await ort.InferenceSession.create(modelPath, { intraOpNumThreads: 2, interOpNumThreads: 1, enableCpuMemArena: false });
  return { async print(raw) {
    const said = speechOnly(raw); if (!said) return null;
    const f = features(said.pcm.subarray(0, RATE * 8)); // oito segundos chegam
    const r = await session.run({ feats: new ort.Tensor('float32', f.data, [1, f.frames, MELS]) });
    return { v: unit(r.embs.data), seconds: said.seconds };
  } };
}
module.exports = { createVoiceId, features, speechOnly, alike, average, unit };
