'use strict';
const { Store } = require('./store');
const MAX_SECONDS = 7 * 24 * 3600;
const spoken = (s, en) => {
  const u = en ? [['hour', 'hours'], ['minute', 'minutes'], ['second', 'seconds']] : [['hora', 'horas'], ['minuto', 'minutos'], ['segundo', 'segundos']];
  const parts = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), Math.round(s % 60)].map((n, i) => n && `${n} ${u[i][n === 1 ? 0 : 1]}`).filter(Boolean);
  return parts.join(en ? ' and ' : ' e ') || (en ? '0 seconds' : '0 segundos');
};
// Temporizadores e lembretes. Sobrevivem a fechar a app: os que passaram entretanto avisam ao abrir.
class Timers {
  constructor(dir, safeStorage, onDue, { now = Date.now, changed = () => {} } = {}, file = 'timers') {
    this.store = new Store(dir, file, safeStorage, []);
    Object.assign(this, { onDue, now, changed, enabled: false, clock: null });
  }
  get list() { return this.store.data; }
  // Um só relógio para o próximo a tocar; em esperas longas volta a ver de hora a hora.
  arm() {
    clearTimeout(this.clock);
    if (!this.enabled || !this.list.length) return;
    const next = Math.min(...this.list.map((t) => t.due));
    this.clock = setTimeout(() => this.check(), Math.max(0, Math.min(next - this.now(), 3600_000)));
  }
  check() {
    const due = this.list.filter((t) => t.due <= this.now());
    if (due.length) {
      this.store.data = this.list.filter((t) => t.due > this.now());
      this.store.save(); this.changed();
      for (const t of due) this.onDue(t, this.now() - t.due > 60_000);
    }
    this.arm();
  }
  setEnabled(on) { this.enabled = on; this.arm(); }
  add(seconds, label = '') {
    const s = Math.round(Number(seconds));
    if (!(s >= 1 && s <= MAX_SECONDS)) return null;
    const t = { id: this.now().toString(36) + Math.random().toString(36).slice(2, 6), due: this.now() + s * 1000, seconds: s, label: String(label || '').replace(/\s+/g, ' ').trim().slice(0, 100) };
    this.store.data = [...this.list, t].slice(-50);
    this.store.save(); this.changed(); this.arm();
    return t;
  }
  cancel(id) { const n = this.list.length; this.store.data = this.list.filter((t) => t.id !== id); if (n !== this.list.length) { this.store.forget(); this.changed(); this.arm(); } return n !== this.list.length; }
  stop() { clearTimeout(this.clock); }
}
module.exports = { Timers, spoken };
