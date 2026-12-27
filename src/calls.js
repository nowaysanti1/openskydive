'use strict';
// Decide, a partir dos programas que usam o microfone ou fazem som, se há uma chamada ou um toque.
// ring: apps em que um som seguido, sem microfone, conta como toque. No navegador não, porque seria qualquer vídeo.
const APPS = {
  whatsapp: { name: 'WhatsApp', exe: ['whatsapp', 'whatsapp.root'], ring: true },
  discord: { name: 'Discord', exe: ['discord', 'discordptb', 'discordcanary'], ring: true },
  teams: { name: 'Teams', exe: ['ms-teams', 'msteams', 'teams'], ring: true },
  telegram: { name: 'Telegram', exe: ['telegram'], ring: true },
  signal: { name: 'Signal', exe: ['signal'], ring: true },
  slack: { name: 'Slack', exe: ['slack'], ring: true },
  zoom: { name: 'Zoom', exe: ['zoom'], ring: true },
  phone: { name: '', exe: ['phoneexperiencehost'], ring: true }, // Ligação ao Telemóvel, do Windows
  browser: { name: '', exe: ['chrome', 'msedge', 'firefox', 'brave', 'opera'], ring: false },
};
const DEFAULT_CALL_APPS = Object.fromEntries(Object.keys(APPS).map((k) => [k, true]));
const EXE = /^[^<>|"\\/:*?]{1,60}$/;

const RING_MS = 1200;   // som somado, dentro de RING_WINDOW, para ser um toque e não o aviso de uma mensagem
const RING_WINDOW = 6000;
const RING_GAP = 6000;  // os toques têm pausas: só acabou depois deste silêncio
const CALL_GAP = 2500;  // trocar de auscultadores a meio larga o microfone por instantes

class CallWatch {
  constructor({ settings, changed, now = Date.now }) {
    Object.assign(this, { settings, changed, now, list: [], seen: new Map(), calls: new Map(), current: null, at: now() });
  }
  // "m whatsapp.root" ou "s msedgewebview2<whatsapp.root"
  feed(text) {
    this.tick();
    this.list = String(text || '').split('|').filter(Boolean).map((l) => ({ mic: l[0] === 'm', names: l.slice(2).split('<') }));
    this.tick();
  }
  find(names) {
    const { apps, extra } = this.settings();
    for (const [id, a] of Object.entries(APPS)) if (names.some((n) => a.exe.includes(n))) return apps[id] ? { id, name: a.name, ring: a.ring } : null;
    const own = extra.find((e) => names.includes(e));
    return own ? { id: own, name: own, ring: false } : null;
  }
  // Programas desconhecidos a usar o microfone agora, para a pessoa os poder juntar.
  others() {
    const { extra } = this.settings();
    return [...new Set(this.list.filter((x) => x.mic && !x.names.some((n) => extra.includes(n) || Object.values(APPS).some((a) => a.exe.includes(n)))).map((x) => x.names[0]))];
  }
  // Chamado também de tempos a tempos, porque o fim de um toque é o silêncio.
  tick() {
    const now = this.now(), gap = Math.min(now - this.at, 1500);
    this.at = now;
    if (!this.settings().on) { this.seen.clear(); this.calls.clear(); return this.set(null); }
    const loud = new Map();
    for (const x of this.list) {
      const app = this.find(x.names);
      if (!app) continue;
      if (x.mic) this.calls.set(app.id, { app, last: now }); else if (app.ring) loud.set(app.id, app);
    }
    for (const [id, app] of loud) { const s = this.seen.get(id) || { app, parts: [], ringing: false }; s.parts.push([now, gap]); s.last = now; this.seen.set(id, s); }
    const { apps, extra } = this.settings(), allowed = (id) => apps[id] || extra.includes(id);
    for (const [id, c] of this.calls) if (now - c.last > CALL_GAP || !allowed(id)) this.calls.delete(id);
    for (const [id, s] of this.seen) {
      s.parts = s.parts.filter(([t]) => now - t < RING_WINDOW);
      if (s.parts.reduce((a, [, ms]) => a + ms, 0) >= RING_MS) s.ringing = true;
      if (now - s.last > RING_GAP || !allowed(id)) this.seen.delete(id);
    }
    const call = [...this.calls.values()][0], ring = [...this.seen.values()].find((s) => s.ringing);
    this.set(call ? { id: call.app.id, name: call.app.name, kind: 'call' } : ring ? { id: ring.app.id, name: ring.app.name, kind: 'ring' } : null);
  }
  set(v) {
    if (v?.id === this.current?.id && v?.kind === this.current?.kind) return;
    this.current = v;
    this.changed(v);
  }
}
module.exports = { APPS, DEFAULT_CALL_APPS, EXE, CallWatch };
