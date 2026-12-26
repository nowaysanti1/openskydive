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

class Segmenter {
  constructor(emit) { this.emit = emit; this.guarded = false; this.level = 'normal'; this.reset(); }

  reset() { this.pre = []; this.speech = null; this.run = 0; this.silence = 0; }

  push(frame, prob) {
    const l = LEVELS[this.level], rule = this.guarded ? { on: l.guard, frames: FRAMES.guarded } : { on: l.on, frames: FRAMES.normal };
    if (!this.speech) {
      this.pre.push(frame);
      this.run = prob >= rule.on ? this.run + 1 : 0;
      if (this.pre.length > PRE_ROLL + this.run) this.pre.shift();
      if (this.run >= rule.frames) {
        this.speech = this.pre;
        this.pre = [];
        this.run = 0;
        this.silence = 0;
        this.emit('start');
      }
      return;
    }
    this.speech.push(frame);
    this.silence = prob < l.off ? this.silence + 1 : 0;
    if (this.silence >= END_SILENCE || this.speech.length >= MAX_FRAMES) {
      const frames = this.speech;
      this.reset();
      const pcm = new Float32Array(frames.length * frame.length);
      frames.forEach((f, i) => pcm.set(f, i * frame.length));
      this.emit('end', pcm);
    }
  }
}
module.exports = { Segmenter, LEVELS, FRAME_MS };
