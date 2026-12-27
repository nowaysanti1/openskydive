'use strict';
// Modo deus: quem pode escolher o tema em qualquer data. Só mexe em temas, nunca em permissões, chaves, conversas ou no PC.
// Entra-se com o GitHub no browser. A autorização não pede acesso a nada, serve uma vez para saber que conta é, e não fica guardada.
const { Store } = require('./plugins/store');
const github = require('./github'), { clean, isId } = github;
const OWNER = 368624650; // número da conta do dono; o nome não conta, porque pode mudar ou ser imitado
const REPO = 'nowaysanti1/openskydive', FILE = 'admins.json';
const VALID = 7 * 86_400_000, RECHECK = 6 * 3_600_000, RETRY = 10 * 60_000;
const THEMES = ['auto', 'normal', 'christmas', 'easter', 'halloween'];

// A lista é pública e vem da internet: aproveita-se só o que tem a forma certa.
function parseList(text) {
  const j = JSON.parse(text);
  if (!j || !Array.isArray(j.admins)) throw new Error('list');
  const seen = new Set([OWNER]), admins = [];
  for (const a of j.admins.slice(0, 200)) if (isId(a?.id) && !seen.has(a.id)) { seen.add(a.id); admins.push({ id: a.id, name: clean(a.name) || String(a.id) }); }
  return { owner: clean(j.owner?.name), admins };
}
const listText = (l) => `${JSON.stringify({ owner: { id: OWNER, name: l.owner }, admins: l.admins }, null, 2)}\n`;

class Admin {
  constructor({ dir, safeStorage, changed = () => {}, open = () => {}, copy = () => {}, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), fetch = (...a) => globalThis.fetch(...a) }) {
    Object.assign(this, { changed, open, copy, now, sleep, fetch });
    this.store = new Store(dir, 'admin', safeStorage, null); // { id, login, admin, checked, list }
    this.login = null; this.error = ''; this.tried = 0; this.busy = null;
  }
  get me() { return this.store.data; }
  get owner() { return this.me?.id === OWNER; }
  // Vale enquanto a última verificação for recente. Um relógio atrasado de propósito não a estica.
  get active() { const m = this.me; return !!m?.admin && m.checked <= this.now() + 3_600_000 && this.now() - m.checked < VALID; }
  view() {
    const m = this.me;
    return { state: this.login ? 'waiting' : m ? 'in' : 'out', code: this.login?.code || '', error: this.error, login: m?.login || '', name: m ? (this.owner && m.list?.owner) || m.list?.admins.find((a) => a.id === m.id)?.name || m.login : '', active: this.active, admin: !!m?.admin, owner: this.owner, checked: m?.checked || 0, ...(this.owner && this.active ? { admins: m.list?.admins || [] } : {}) };
  }
  done(error = '') { this.error = error; this.changed(); return this.view(); }
  async ask(url, { form, token, raw } = {}) {
    const r = await this.fetch(url, { method: form ? 'POST' : 'GET', signal: AbortSignal.timeout(15_000), ...(form ? { body: new URLSearchParams(form) } : {}),
      headers: { accept: raw ? 'application/vnd.github.raw+json' : 'application/json', 'user-agent': 'OpenSkydive', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    return r;
  }

  async signIn() {
    if (this.login) return this.view();
    const mine = this.login = { code: '' }; this.error = '';
    let d;
    try { d = await github.begin((...a) => this.ask(...a)); } catch { if (this.login === mine) this.login = null; return this.done('net'); }
    if (this.login !== mine) return this.view();
    mine.code = d.user_code; this.changed();
    this.poll(mine, d).catch((e) => { if (this.login === mine) { this.login = null; this.done(['denied', 'expired'].includes(e.code) ? e.code : 'net'); } });
    return this.view();
  }
  async poll(mine, d) {
    const u = await github.finish((...a) => this.ask(...a), d, { sleep: (ms) => this.sleep(ms), now: () => this.now(), alive: () => this.login === mine });
    if (!u) return;
    this.store.data = { id: u.id, login: u.login, admin: u.id === OWNER, checked: u.id === OWNER ? this.now() : 0, list: null };
    this.store.save(); this.login = null;
    await this.check();
  }
  openGithub() { if (this.login?.code) { this.copy(this.login.code); this.open('https://github.com/login/device'); } }
  cancel() { this.login = null; return this.done(); }
  signOut() { this.login = null; this.store.data = null; this.store.forget(); return this.done(); }

  async fetchList() {
    const r = await this.ask(`https://api.github.com/repos/${REPO}/contents/${FILE}`, { raw: true });
    if (r.status === 404) return { missing: true, owner: '', admins: [] }; // ainda não foi criada: só o dono é administrador
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return parseList(await r.text());
  }
  async check() {
    const who = this.me;
    if (!who) return this.view();
    this.tried = this.now();
    let list;
    try { list = await this.fetchList(); } catch { return this.done('check'); } // sem internet fica a última verificação
    if (this.me?.id !== who.id) return this.view();
    this.store.data = { ...this.me, admin: this.owner || list.admins.some((a) => a.id === who.id), checked: this.now(), list };
    this.store.save();
    return this.done();
  }
  // Chamado de tempos a tempos. Sem ninguém dentro, não usa a internet.
  tick() {
    const on = this.active;
    if (this.was !== undefined && this.was !== on) this.changed();
    this.was = on;
    if (this.me && !this.login && this.now() - this.me.checked > RECHECK && Math.abs(this.now() - this.tried) > RETRY) this.check().catch(() => {});
  }

  /* Só o dono. A app não escreve no GitHub: prepara o texto, e é ele que o grava no site. */
  async find(login) {
    if (!this.owner || !this.active) return { code: 'notowner' };
    const name = String(login || '').trim().replace(/^@|^https:\/\/github\.com\//, '').replace(/\/$/, '');
    if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(name)) return { code: 'badlogin' };
    try {
      const r = await this.ask(`https://api.github.com/users/${name}`);
      if (r.status === 404) return { code: 'nologin' };
      const u = await r.json();
      if (!r.ok || !isId(u.id)) return { code: 'net' };
      if (u.type !== 'User') return { code: 'nologin' };
      if (u.id === OWNER) return { code: 'isowner' };
      return { ok: true, id: u.id, login: clean(u.login), since: String(u.created_at || '').slice(0, 4) };
    } catch { return { code: 'net' }; }
  }
  async prepare({ add, remove, agreed } = {}) {
    if (!this.owner || !this.active) return { code: 'notowner' };
    if (add && agreed !== true) return { code: 'notagreed' };
    let list;
    try { list = await this.fetchList(); } catch { return { code: 'net' }; }
    if (add) {
      if (!isId(add.id) || add.id === OWNER) return { code: 'isowner' };
      if (list.admins.some((a) => a.id === add.id)) return { code: 'already' };
      list.admins.push({ id: add.id, name: clean(add.name) || String(add.id) });
    } else if (remove === OWNER || !list.admins.some((a) => a.id === remove)) return { code: 'notlisted' };
    else list.admins = list.admins.filter((a) => a.id !== remove);
    this.copy(listText({ owner: list.owner || this.me.list?.owner || this.me.login, admins: list.admins }));
    this.open(list.missing ? `https://github.com/${REPO}/new/main?filename=${FILE}` : `https://github.com/${REPO}/edit/main/${FILE}`);
    return { ok: true, missing: !!list.missing };
  }
}
module.exports = { Admin, THEMES, OWNER, REPO, parseList, listText };
