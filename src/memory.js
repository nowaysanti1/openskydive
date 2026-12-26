'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { cleanName } = require('./identity');

const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const SECRET = /\d(?:[ .-]?\d){8,}|palavra[- ]?passe|password|\bsenha\b|\bpin\b|\bcvv\b|\biban\b/i;

// O que o utilizador contou sobre si. Fica só neste PC, cifrado com a conta do Windows.
class Memory {
  constructor(dir, safeStorage) {
    this.file = path.join(dir, 'memory.dat');
    this.safe = safeStorage;
    this.facts = [];
    this.name = '';
    try {
      const saved = JSON.parse(this.safe.decryptString(fs.readFileSync(this.file)));
      if (Array.isArray(saved)) this.facts = saved; // formato da versão 1.3
      else { this.facts = saved.facts || []; this.name = saved.name || ''; }
    } catch {}
  }
  save() {
    if (!this.facts.length && !this.name) { fs.rmSync(this.file, { force: true }); return; }
    fs.writeFileSync(`${this.file}.tmp`, this.safe.encryptString(JSON.stringify({ name: this.name, facts: this.facts })));
    fs.renameSync(`${this.file}.tmp`, this.file);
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
    this.save();
    return gone;
  }
  setName(raw) {
    const name = raw ? cleanName(raw) : '';
    if (name === null) return null;
    this.name = name;
    this.save();
    return name;
  }
  clear() { this.facts = []; this.name = ''; this.save(); }
}
module.exports = { Memory };
