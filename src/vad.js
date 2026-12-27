'use strict';
// Transforma probabilidades de fala (uma por bloco de 32 ms) em frases completas.
const FRAME_MS = 32;
const PRE_ROLL = 10;        // ~320 ms guardados antes do início detetado
const END_SILENCE = 22;     // ~700 ms de silêncio terminam a frase
const MAX_FRAMES = 870;     // ~28 s, limite da janela do Whisper

// Sensibilidade do microfone: num sítio com barulho exige mais certeza, com voz baixa exige menos.
const LEVELS = { low: { on: 0.68, off: 0.45, guard: 0.85 }, normal: { on: 0.5, off: 0.35, guard: 0.75 }, high: { on: 0.32, off: 0.2, guard: 0.65 } };
// Enquanto o assistente fala exige mais certeza, para o eco não o interromper.
const FRAMES = { normal: 4, guarded: 9 };
// Voz verdadeira, mesmo baixinha, dá vários blocos seguidos de grande certeza. Toques e avisos só dão picos soltos.
const SURE = 0.8, SURE_FRAMES = { low: 7, normal: 6, high: 5 };
const SAMPLE = 42, WINDOW = 70, EVERY = 31; // vozes conhecidas: compara ao fim de ~1,3 s, e depois os últimos ~2,2 s a cada segundo
const EARLY = 70;          // ~2,2 s: já chega para saber se a pessoa disse a frase de ativação
const PAUSE = 10;          // ~320 ms de silêncio: provavelmente acabou, já se pode ir adiantando
// Ruído "Forte": a interface ajusta o som para a voz da pessoa ficar sempre neste nível. O que chega bem mais baixo vem de longe (televisão, outra pessoa) e conta como silêncio.
const VOICE = 0.06, NEAR = VOICE * 10 ** (-9 / 20), FADE = 0.86;
const UNSURE_KEEP = 31;     // ~1 s: o que veio muito antes da voz era só som de fundo

class Segmenter {
  constructor(emit) { this.emit = emit; this.guarded = false; this.level = 'normal'; this.near = 0; this.sampling = false; this.reset(); }

  reset() { this.pre = []; this.speech = null; this.run = 0; this.silence = 0; this.sure = 0; this.voice = this.told = false; this.nextSample = SAMPLE; this.loud = 0; }

  push(frame, prob) {
    if (this.near) { this.loud = Math.max(rms(frame), this.loud * FADE); if (this.loud < this.near) prob = 0; }
    const l = LEVELS[this.level], rule = this.guarded ? { on: l.guard, frames: FRAMES.guarded } : { on: l.on, frames: FRAMES.normal };
    this.sure = prob >= SURE ? this.sure + 1 : 0;
    if (!this.speech) {
      this.pre.push(frame);
      this.run = prob >= rule.on ? this.run + 1 : 0;
      if (this.pre.length > PRE_ROLL + this.run) this.pre.shift();
      if (this.run >= rule.frames) {
        this.speech = this.pre;
        this.pre = [];
        this.run = 0;
        this.silence = 0;
        this.confirm();
      }
      return;
    }
    this.speech.push(frame);
    this.confirm();
    if (!this.voice && this.speech.length > UNSURE_KEEP) this.speech.shift();
    this.silence = prob < l.off ? this.silence + 1 : 0;
    if (this.sampling && this.voice && this.silence < PAUSE && this.speech.length >= this.nextSample) {
      this.nextSample = this.speech.length + EVERY; const at = Math.max(0, this.speech.length - WINDOW);
      this.emit('sample', this.pcm(this.speech.slice(at)), at);
    }
    if (this.voice && !this.told && this.speech.length >= EARLY) { this.told = true; this.emit('early', this.pcm(this.speech)); }
    if (this.voice && this.silence === PAUSE) this.emit('pause', this.pcm(this.speech));
    if (this.silence >= END_SILENCE || this.speech.length >= MAX_FRAMES) {
      const frames = this.speech, voice = this.voice, calm = this.silence >= END_SILENCE;
      this.reset();
      if (!voice) return; // toque, música ou barulho: é como se não tivesse acontecido
      this.emit('end', this.pcm(frames), calm); // calm: não disse mais nada depois do último 'pause'
    }
  }
  pcm(frames) {
    const n = frames[0].length, out = new Float32Array(frames.length * n);
    frames.forEach((f, i) => out.set(f, i * n));
    return out;
  }

  confirm() {
    if (this.voice || this.sure < SURE_FRAMES[this.level]) return;
    this.voice = true;
    this.emit('start');
  }
}
const rms = (f) => { let s = 0; for (const v of f) s += v * v; return Math.sqrt(s / f.length); };
// Volume de uma fala, sem contar as pausas.
function loudness(pcm) {
  const all = []; for (let i = 0; i + 512 <= pcm.length; i += 512) all.push(rms(pcm.subarray(i, i + 512)));
  const top = Math.max(0, ...all), spoken = all.filter((v) => v > top * 0.15).sort((a, b) => a - b);
  return spoken.length ? spoken[Math.floor(spoken.length * 0.8)] : 0;
}
module.exports = { Segmenter, LEVELS, FRAME_MS, NEAR, VOICE, WINDOW, EVERY, loudness };
