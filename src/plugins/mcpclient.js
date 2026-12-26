'use strict';
// Cliente MCP mínimo: um programa neste PC (stdio) ou um endereço (HTTP).
const { spawn, execFile } = require('node:child_process');
const readline = require('node:readline');
const VERSION = '2025-06-18';
// O programa só recebe o básico do Windows, nunca as variáveis todas da pessoa.
const KEEP = ['APPDATA', 'COMSPEC', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA', 'PATH', 'PATHEXT', 'PROCESSOR_ARCHITECTURE', 'PROGRAMDATA', 'PROGRAMFILES', 'SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'TMP', 'USERNAME', 'USERPROFILE', 'WINDIR'];
const baseEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => KEEP.includes(k.toUpperCase())));
const err = (code, detail) => Object.assign(new Error(detail || code), { code });

class McpClient {
  constructor({ kind, target, values = {} }, onClose = () => {}) { Object.assign(this, { kind, target, values, onClose, pending: new Map(), nextId: 1, open: false, tools: [], session: null }); }

  async start(timeout = 60_000) {
    if (this.kind === 'command') this.launch();
    try {
      const hello = await this.request('initialize', { protocolVersion: VERSION, capabilities: {}, clientInfo: { name: 'openskydive', version: '1' } }, timeout);
      this.version = hello?.protocolVersion || VERSION;
      await this.notify('notifications/initialized');
      const tools = [];
      let cursor;
      for (let page = 0; page < 10; page++) {
        const r = await this.request('tools/list', cursor ? { cursor } : {}, 30_000);
        tools.push(...(r?.tools || []));
        if (!(cursor = r?.nextCursor)) break;
      }
      this.tools = tools.filter((t) => t && typeof t.name === 'string');
      this.open = true;
    } catch (e) { this.stop(); throw e; }
    return this.tools;
  }

  launch() {
    // O comando foi escrito e aprovado pela pessoa, tal como numa linha de comandos.
    const p = this.proc = spawn(this.target, { shell: true, windowsHide: true, env: { ...baseEnv(), ...this.values }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    p.stderr.on('data', (d) => { stderr = (stderr + d).slice(-300); });
    p.stdin.on('error', () => {});
    readline.createInterface({ input: p.stdout }).on('line', (l) => { let m; try { m = JSON.parse(l); } catch { return; } this.receive(m); });
    const gone = () => { if (this.proc !== p) return; this.proc = null; this.open = false; for (const w of this.pending.values()) w.reject(err('mcpstopped', stderr.trim())); this.pending.clear(); this.onClose(); };
    p.on('error', gone); p.on('exit', gone);
  }

  receive(m) {
    if (m.method) { // pedidos do plugin: só respondemos ao "ping"
      if (m.id !== undefined && this.proc) this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, ...(m.method === 'ping' ? { result: {} } : { error: { code: -32601, message: 'Not supported' } }) }) + '\n');
      return;
    }
    const w = this.pending.get(m.id);
    if (!w) return;
    this.pending.delete(m.id);
    m.error ? w.reject(err('mcperror', String(m.error.message).slice(0, 300))) : w.resolve(m.result);
  }

  request(method, params, timeout = 60_000) {
    const id = this.nextId++, msg = { jsonrpc: '2.0', id, method, params };
    if (this.kind === 'url') return this.post(msg, timeout);
    return new Promise((resolve, reject) => {
      if (!this.proc) return reject(err('mcpstopped'));
      const timer = setTimeout(() => { this.pending.delete(id); reject(err('timeout')); }, timeout);
      this.pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      this.proc.stdin.write(JSON.stringify(msg) + '\n');
    });
  }
  async notify(method) {
    const msg = { jsonrpc: '2.0', method };
    if (this.kind === 'url') await this.post(msg, 15_000); else this.proc?.stdin.write(JSON.stringify(msg) + '\n');
  }

  async post(msg, timeout) {
    let res;
    try {
      res = await fetch(this.target, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout), body: JSON.stringify(msg),
        headers: { ...this.values, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(this.version ? { 'MCP-Protocol-Version': this.version } : {}), ...(this.session ? { 'Mcp-Session-Id': this.session } : {}) } });
    } catch (e) { throw err(e.name === 'TimeoutError' ? 'timeout' : 'network', e.cause?.message || e.message); }
    if (res.status === 401 || res.status === 403) throw err('mcplogin');
    if (!res.ok) throw err('mcperror', `HTTP ${res.status}`);
    this.session = res.headers.get('mcp-session-id') || this.session;
    if (msg.id === undefined) { await res.body?.cancel(); return null; }
    const done = (m) => { if (m.error) throw err('mcperror', String(m.error.message).slice(0, 300)); return m.result; };
    if (!/event-stream/.test(res.headers.get('content-type') || '')) return done(await res.json());
    const decoder = new TextDecoder();
    let buf = '';
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true }).replace(/\r/g, '');
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const data = buf.slice(0, i).split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
        buf = buf.slice(i + 2);
        let m; try { m = JSON.parse(data); } catch { continue; }
        if (m.id === msg.id && !m.method) return done(m);
      }
    }
    throw err('mcperror', 'no answer');
  }

  async call(name, args) {
    const r = await this.request('tools/call', { name, arguments: args || {} });
    const text = (r?.content || []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n') || JSON.stringify(r?.structuredContent ?? 'Done');
    return { text: text.slice(0, 8000), error: !!r?.isError };
  }

  stop() {
    const p = this.proc;
    this.proc = null; this.open = false;
    for (const w of this.pending.values()) w.reject(err('mcpstopped'));
    this.pending.clear();
    if (!p) return;
    p.stdin.end();
    // O comando corre dentro de uma linha de comandos: fecha também o que ela abriu.
    if (p.exitCode === null) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {});
  }
}
module.exports = { McpClient };
