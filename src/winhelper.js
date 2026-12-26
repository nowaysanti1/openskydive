'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');

// Ficheiros lidos por processos externos têm de estar fora do app.asar.
const unpacked = (p) => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

class WinHelper {
  constructor(script = 'winhelper.ps1', onEvent = () => {}) { this.script = script; this.onEvent = onEvent; this.pending = new Map(); this.nextId = 1; this.proc = null; }

  start() {
    if (this.proc) return;
    const script = unpacked(path.join(__dirname, this.script));
    const proc = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', ...(this.script === 'control.ps1' ? ['-MTA'] : []), '-ExecutionPolicy', 'Bypass', '-File', script],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = proc;
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr = (stderr + d).slice(-500); });
    proc.stdin.on('error', () => {});
    readline.createInterface({ input: proc.stdout }).on('line', (line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (msg.event) { if (this.proc === proc) this.onEvent(msg); return; } // um processo já parado não interrompe o novo
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      msg.ok ? p.resolve(msg.data) : p.reject(new Error(msg.error));
    });
    const gone = (why) => {
      if (this.proc !== proc) return;
      this.proc = null;
      for (const p of this.pending.values()) p.reject(new Error(`Ajudante do Windows parou: ${why} ${stderr}`));
      this.pending.clear();
    };
    proc.on('error', (e) => gone(e.message));
    proc.on('exit', (code) => gone(`código ${code}`));
  }

  call(op, args = {}) {
    this.start();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.proc.stdin.write(JSON.stringify({ id, op, ...args }) + '\n');
    });
  }

  stop() {
    const p = this.proc;
    this.proc = null;
    p?.stdin.end(); p?.kill();
    for (const w of this.pending.values()) w.reject(new Error('stopped'));
    this.pending.clear();
  }
}
module.exports = { WinHelper };
