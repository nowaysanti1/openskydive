'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { cleanName } = require('./identity');
const { writeAtomic, readSafe } = require('./atomic'), { forgetIn } = require('./saves');

const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const SECRET = /\d(?:[ .-]?\d){8,}|palavra[- ]?passe|password|\bsenha\b|\bpin\b|\bcvv\b|\biban\b/i;

// O que o utilizador contou sobre si. Fica só neste PC, cifrado com a conta do Windows.
class Memory {
  constructor(dir, safeStorage) {
    this.dir = dir; this.file = path.join(dir, 'memory.dat');
    this.safe = safeStorage;
    this.facts = [];
    this.name = '';
    this.say = ''; // como se diz o nome em voz alta, se for diferente
    const saved = readSafe(this.file, (b) => JSON.parse(this.safe.decryptString(b)))?.value;
    if (saved) {
      if (Array.isArray(saved)) this.facts = saved; // formato da versão 1.3
      else { this.facts = saved.facts || []; this.name = saved.name || ''; this.say = saved.say || ''; }
    }
  }
  save() {
    if (!this.facts.length && !this.name) { fs.rmSync(this.file, { force: true }); return; }
    writeAtomic(this.file, this.safe.encryptString(JSON.stringify({ name: this.name, facts: this.facts, ...(this.say ? { say: this.say } : {}) })), { keep: true });
  }
  add(raw) {
    const fact = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!fact || fact.length > 200 || SECRET.test(fact)) return null;
    if (!this.facts.some((f) => plain(f) === plain(fact))) { this.facts = [...this.facts, fact].slice(-50); this.save(); }
    return fact;
  }
  forget(raw) {
    const q = plain(String(raw || ''));
    const i = q ? this.facts.findIndex((f) => plain(f) === q) : -1;
    const j = i >= 0 || !q ? i : this.facts.findIndex((f) => plain(f).includes(q));
    if (j < 0) return null;
    const [gone] = this.facts.splice(j, 1);
    this.save(); forgetIn(this.dir, 'memory.dat'); // o que se esquece também sai das cópias
    return gone;
  }
  // exact: escrito pela própria pessoa, fica com as maiúsculas e minúsculas dela.
  setName(raw, exact = false) {
    const name = raw ? cleanName(raw, exact) : '';
    if (name === null) return null;
    if (name.toLowerCase() !== this.name.toLowerCase()) this.say = '';
    this.name = name;
    this.save();
    return name;
  }
  setSay(raw) { this.say = (this.name && raw && cleanName(raw, true)) || ''; this.save(); }
  clear() { this.facts = []; this.name = this.say = ''; this.save(); forgetIn(this.dir, 'memory.dat'); }
}
module.exports = { Memory };
