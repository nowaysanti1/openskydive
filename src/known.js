'use strict';
// Vozes conhecidas: até cinco pessoas que aceitaram. Guarda só a impressão de cada voz, cifrada neste PC; o som nunca é guardado nem sai daqui.
// É uma ajuda contra filmes e outras pessoas, não uma proteção: uma gravação ou uma voz parecida pode passar.
const { Store } = require('./plugins/store');
const { alike, average } = require('./voiceid');
const { WINDOW, EVERY } = require('./vad');
const BLOCK = 512;
const MAX = 5, LONG = 1.2, LIMIT = 0.53, FIRST_LIMIT = 0.56, NEAR_LIMIT = 0.4, RECENT = 20_000, SAME = 0.33, CONFUSE = 0.58;
// Frases a ler: compridas primeiro, depois a frase de ativação e respostas curtas, que são as mais difíceis de reconhecer.
const phrases = (wake) => [
  { text: 'Lembra-me amanhã de manhã de telefonar à minha avó.', long: true }, { text: 'Gosto de ouvir música enquanto arrumo o meu quarto.', long: true },
  { text: 'Tomorrow I would like to read a good book by the window.', long: true }, { text: 'What time does the next train leave for the city?', long: true },
  { text: wake || 'Olá, estou aqui.' }, { text: wake || 'Olá, estou aqui.' }, { text: 'Sim.' }, { text: 'Yes.' }];
const cleanName = (s) => String(s ?? '').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30);

class KnownVoices {
  constructor({ dir, safeStorage, print, wake = () => null, changed = () => {}, now = Date.now }) {
    Object.assign(this, { print, wake, changed, now });
    this.store = new Store(dir, 'voices', safeStorage, []); // { id, name, agreed, long: [[…]], short: [[…]] }
    this.learning = null; this.last = 0;
  }
  get people() { return this.store.data; }
  view() {
    const l = this.learning;
    return { people: this.people.map(({ id, name, agreed }) => ({ id, name, agreed })), max: MAX, learning: l && { mode: l.mode, name: l.name, step: l.step, total: l.list.length, text: l.list[l.step]?.text || '', note: l.note, canSkip: l.mode === 'learn' && l.step >= 2 }, result: this.result || null };
  }
  score(person, p) {
    if (p.seconds >= LONG) return Math.max(alike(average(person.long), p.v), ...person.long.map((q) => alike(q, p.v) - 0.03));
    return Math.max(alike(average(person.long), p.v), ...person.short.map((q) => alike(q, p.v)));
  }
  best(p) { return this.people.map((x) => ({ id: x.id, name: x.name, score: this.score(x, p) })).sort((a, b) => b.score - a.score)[0] || null; }
  // Quem está a falar, ou null. Uma fala muito curta logo a seguir a uma voz conhecida ("Sim") precisa de menos certeza.
  // done: já acabou de falar. O primeiro pedaço engana mais, por isso pede mais certeza; se não chegar, decide-se com o resto.
  async who(pcm, done = true) {
    const p = await this.print(pcm); if (!p) return null;
    const b = this.best(p), recent = done && p.seconds < LONG && this.now() - this.last < RECENT;
    if (!b || b.score < (!done ? FIRST_LIMIT : recent ? NEAR_LIMIT : LIMIT)) return null;
    this.last = this.now(); return b;
  }

  start({ name, agreed, id } = {}) {
    const old = id && this.people.find((p) => p.id === id); name = old ? old.name : cleanName(name); this.result = null;
    if (agreed !== true) return { code: 'agree' };
    if (!name) return { code: 'name' };
    if (!old && this.people.length >= MAX) return { code: 'full' };
    if (!old && this.people.some((p) => p.name.toLowerCase() === name.toLowerCase())) return { code: 'taken' };
    this.learning = { mode: 'learn', id: old?.id || null, name, step: 0, list: phrases(this.wake()), long: [], short: [], note: '' };
    return { ok: true };
  }
  test() { this.result = null; if (!this.people.length) return { code: 'none' }; this.learning = { mode: 'test', name: '', step: 0, list: [{ text: '' }], note: '' }; return { ok: true }; }
  stop() { this.learning = null; }
  skip() { const l = this.learning; if (l?.mode === 'learn' && l.step >= 2) { l.note = ''; this.next(); } }
  next() {
    const l = this.learning; if (++l.step < l.list.length) return;
    const person = { id: l.id || Math.max(0, ...this.people.map((p) => p.id)) + 1, name: l.name, agreed: new Date(this.now()).toISOString().slice(0, 10), long: l.long.map((v) => [...v]), short: l.short.map((v) => [...v]) };
    const twin = this.people.filter((p) => p.id !== person.id).find((p) => alike(average(p.long), average(l.long)) > CONFUSE);
    this.store.data = [...this.people.filter((p) => p.id !== person.id), person].sort((a, b) => a.id - b.id); this.store.save();
    this.learning = null; this.result = { code: twin ? 'twin' : 'learned', name: person.name, other: twin?.name };
  }
  // Uma fala acabada durante a aprendizagem ou o teste. O som é largado logo a seguir.
  async heard(pcm) {
    const l = this.learning; if (!l) return;
    const p = await this.print(pcm).catch(() => null); if (this.learning !== l) return;
    if (l.mode === 'test') { const b = p && this.best(p); this.learning = null; this.result = !p ? { code: 'short' } : { code: b.score >= LIMIT ? 'match' : 'nomatch', name: b.name, pct: Math.max(0, Math.round(b.score * 100)) }; return this.changed(); }
    const want = l.list[l.step];
    if (!p || (want.long && p.seconds < 1.3) || (!want.long && p.seconds > 3)) l.note = want.long ? 'short' : 'long';
    else if (l.long.length && alike(average(l.long), p.v) < (want.long ? SAME : SAME - 0.1)) l.note = 'other';
    else { l.note = ''; (want.long ? l.long : l.short).push(p.v); this.next(); }
    this.changed();
  }
  // Vozes trazidas de outro PC pela própria pessoa: só as que faltam, até ao limite.
  take(list) { let n = 0; for (const v of list) if (this.people.length < MAX && !this.people.some((p) => p.name.toLowerCase() === v.name.toLowerCase())) { this.store.data = [...this.people, { ...v, id: Math.max(0, ...this.people.map((p) => p.id)) + 1 }]; n++; } if (n) { this.store.save(); this.changed(); } return n; }
  remove(id) { this.store.data = this.people.filter((p) => p.id !== id); this.store.forget(); this.result = null; if (this.learning?.id === id) this.learning = null; }
}

// Entre o detetor de fala e a conversa: enquanto não se souber que é uma voz conhecida, nada passa, nem para a IA nem para a transcrição.
class Gate {
  constructor({ active, who, forward, stranger, failed = () => {}, now = Date.now }) { for (const f of [active, who, forward, stranger]) if (typeof f !== 'function') throw new TypeError('Gate'); Object.assign(this, { active, who, forward, stranger, failed, now }); this.free = 0; this.reset(); }
  reset() { this.gen = (this.gen || 0) + 1; this.now_ = null; this.chain = Promise.resolve(); }
  allowNext() { this.free = this.now() + 12_000; } // atalho ou botão: foi a pessoa que pediu para ser ouvida
  feed(m) {
    if (!this.active()) { this.now_ = null; if (m.type !== 'sample') this.forward(m); return this.chain; }
    if (m.type === 'start') { this.now_ = { known: this.free > this.now() }; this.free = 0; if (this.now_.known) this.forward(m); return this.chain; }
    const cur = this.now_, gen = this.gen; if (!cur) return this.chain;
    if (m.type === 'end') this.now_ = null;
    return this.chain = this.chain.then(async () => {
      if (gen !== this.gen) return;
      if (!cur.known) {
        const done = m.type === 'pause' || m.type === 'end', tail = (m.pcm?.length || 0) - WINDOW * BLOCK; let who = null, at = m.at || 0;
        try {
          who = await this.who(m.pcm, done);
          if (!who && done && tail > EVERY * BLOCK) { at = Math.floor(tail / BLOCK); who = await this.who(m.pcm.subarray(at * BLOCK), false); } // pode ter falado só no fim, por cima de um filme
        } catch (e) { this.failed(e); } // sem conseguir comparar, fica por desconhecida
        if (gen !== this.gen) return;
        if (who) { cur.known = true; cur.from = at > EVERY ? (at - EVERY) * BLOCK : 0; this.forward({ type: 'start' }); } // o que se ouviu antes dela não segue
      }
      if (cur.known) { if (m.type !== 'sample') this.forward(cur.from ? { ...m, pcm: m.pcm.slice(cur.from) } : m); } else if (m.type === 'end') this.stranger();
    });
  }
}
module.exports = { KnownVoices, Gate, phrases, MAX, LIMIT };
