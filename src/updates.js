'use strict';
// Versões novas, publicadas no GitHub. Procura uma vez por dia, mostra o que mudou e só descarrega e instala quando a pessoa carrega no botão. Não envia nada sobre ela nem sobre o PC.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const DAY = 86_400_000, MAX = 600 * 2 ** 20, FILE = /^OpenSkyDive_Setup_(\d{1,3}\.\d{1,3}\.\d{1,3})\.exe$/;
const parts = (v) => /^v?(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(v || ''))?.slice(1).map(Number) || null;
const newer = (a, b) => { const x = parts(a), y = parts(b); if (!x || !y) return false; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const fail = (code) => Object.assign(new Error(code), { code });
// As notas vêm da internet: ficam em texto simples e curtas.
const notesOf = (body) => String(body || '').replace(/\r/g, '').split('\n').map((l) => l.replace(/^#+\s*/, '').replace(/^\s*[-*]\s+/, '• ').replace(/[*_`]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[\p{Cc}\p{Cf}]/gu, '').trim()).filter((l) => l && !/sha-?256|[0-9a-f]{64}/i.test(l)).slice(0, 30).join('\n').slice(0, 3000);
// Só um instalador com o nome certo, do sítio certo e com a soma de verificação publicada.
function readRelease(j, repo) {
  const version = parts(j?.tag_name)?.join('.'); if (!version || j.draft || j.prerelease) return null;
  const a = (Array.isArray(j.assets) ? j.assets : []).find((x) => FILE.exec(x?.name)?.[1] === version); if (!a) return null;
  const sha = /^sha256:([0-9a-f]{64})$/i.exec(a.digest || '')?.[1] || /\b([0-9a-f]{64})\b/i.exec(j.body || '')?.[1], url = `https://github.com/${repo}/releases/download/${j.tag_name}/${a.name}`;
  if (a.browser_download_url !== url || !(a.size > 1e6 && a.size < MAX)) return null;
  return { version, notes: notesOf(j.body), name: a.name, url, size: a.size, sha: sha ? sha.toLowerCase() : null };
}
async function hashOf(file) { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(file)) h.update(c); return h.digest('hex'); }

class Updates {
  constructor({ version, dir, repo, fetch = (...a) => globalThis.fetch(...a), changed = () => {}, now = Date.now, last = () => 0, setLast = () => {} }) {
    Object.assign(this, { version, repo, fetch, changed, now, last, setLast, dir: path.join(dir, 'updates') }); this.state = 'idle'; this.next = null; this.pct = 0; this.code = ''; this.ctl = null;
  }
  view() { return { version: this.version, state: this.state, pct: this.pct, code: this.code, next: this.next && { version: this.next.version, notes: this.next.notes, size: this.next.size } }; }
  set(state, code = '') { this.state = state; this.code = code; this.changed(this.view()); return this.view(); }
  get due() { return this.now() - this.last() > DAY || this.last() > this.now(); }
  async check() {
    if (['checking', 'downloading', 'ready'].includes(this.state)) return this.view();
    this.set('checking');
    try {
      const r = await this.fetch(`https://api.github.com/repos/${this.repo}/releases/latest`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'OpenSkydive' }, signal: AbortSignal.timeout(20_000) });
      if (r.status === 403 || r.status === 429) return this.set('failed', 'busy'); if (!r.ok) return this.set('failed', 'network');
      const found = readRelease(await r.json(), this.repo); this.setLast(this.now());
      if (!found || !newer(found.version, this.version)) { this.next = null; this.clean(); return this.set('none'); }
      this.next = found; return this.set('found');
    } catch { return this.set('failed', 'network'); }
  }
  clean() { try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch {} }
  cancel() { this.ctl?.abort(); }
  async download() {
    const n = this.next; if (!n || !['found', 'failed'].includes(this.state)) return this.view(); if (!n.sha) return this.set('failed', 'nosum');
    const ctl = this.ctl = new AbortController(), part = path.join(this.dir, `${n.name}.part`); let fd; this.pct = 0; this.set('downloading');
    try {
      this.clean(); fs.mkdirSync(this.dir, { recursive: true });
      const r = await this.fetch(n.url, { headers: { 'user-agent': 'OpenSkydive' }, signal: ctl.signal }); if (!r.ok || !r.body) throw fail('network'); if (r.url && !/^https:\/\/([a-z0-9-]+\.)*(github\.com|githubusercontent\.com)\//.test(r.url)) throw fail('bad');
      const h = crypto.createHash('sha256'); let got = 0; fd = fs.openSync(part, 'w');
      for await (const c of r.body) { got += c.length; if (got > n.size) throw fail('bad'); h.update(c); let at = 0; while (at < c.length) at += fs.writeSync(fd, c, at); const pct = Math.floor((got / n.size) * 100); if (pct !== this.pct) { this.pct = pct; this.changed(this.view()); } }
      fs.closeSync(fd); fd = undefined; if (got !== n.size || h.digest('hex') !== n.sha) throw fail('bad');
      fs.renameSync(part, path.join(this.dir, n.name)); return this.set('ready');
    } catch (e) {
      if (fd !== undefined) try { fs.closeSync(fd); } catch {} this.clean();
      return ctl.signal.aborted ? this.set('found') : this.set('failed', ['bad', 'ENOSPC'].includes(e.code) ? (e.code === 'bad' ? 'bad' : 'disk') : 'network');
    } finally { this.ctl = null; }
  }
  // Volta a conferir mesmo antes de instalar: o ficheiro pode ter mudado entretanto.
  async file() {
    const f = this.next && path.join(this.dir, this.next.name); if (this.state !== 'ready') return null;
    if (await hashOf(f).catch(() => '') !== this.next.sha) { this.clean(); this.set('failed', 'bad'); return null; } return f;
  }
}
module.exports = { Updates, readRelease, newer, notesOf };
