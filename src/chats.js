'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { norm } = require('./text');
const { writeAtomic } = require('./atomic'), { forgetIn } = require('./saves');

const MAX = 200; // as mais antigas saem quando se passa disto
const ID = /^[0-9a-f]{16}$/;

// As conversas ficam só neste PC, um ficheiro cada, cifradas com a conta do Windows.
class Chats {
  constructor(dir, safeStorage) {
    this.root = dir; this.dir = path.join(dir, 'chats');
    this.safe = safeStorage;
    this.all = new Map();
    let files = [];
    try { files = fs.readdirSync(this.dir).filter((f) => /^[0-9a-f]{16}\.dat$/.test(f)); } catch {}
    for (const f of files) {
      try {
        const c = JSON.parse(this.safe.decryptString(fs.readFileSync(path.join(this.dir, f))));
        if (ID.test(c.id) && Array.isArray(c.lines)) this.all.set(c.id, c);
      } catch {} // ilegível: fica no disco, não aparece
    }
  }
  file(id) { return path.join(this.dir, `${id}.dat`); }
  create() { return { id: crypto.randomBytes(8).toString('hex'), title: '', at: Date.now(), lines: [] }; }
  add(chat, line) {
    if (chat.gone) return; // apagada enquanto a resposta chegava
    chat.lines.push(line);
    if (chat.lines.length > 600) chat.lines.splice(0, chat.lines.length - 600);
    if (!chat.title && line.kind === 'user') chat.title = line.text.replace(/\s+/g, ' ').trim().slice(0, 80);
    chat.at = Date.now();
    this.all.set(chat.id, chat);
    this.save(chat);
    for (const old of this.sorted().slice(MAX)) this.remove(old.id);
  }
  save(chat) {
    if (!this.safe.isEncryptionAvailable()) return; // nunca às claras no disco
    fs.mkdirSync(this.dir, { recursive: true });
    writeAtomic(this.file(chat.id), this.safe.encryptString(JSON.stringify(chat)));
  }
  sorted() { return [...this.all.values()].sort((a, b) => b.at - a.at); }
  list(query = '') {
    const q = norm(String(query));
    return this.sorted().filter((c) => !q || norm(c.title).includes(q) || c.lines.some((l) => l.text && norm(l.text).includes(q))).map(({ id, title, at }) => ({ id, title, at }));
  }
  get(id) { return this.all.get(id) || null; }
  remove(id) {
    const c = this.all.get(id);
    if (!c) return false;
    c.gone = true;
    this.all.delete(id);
    fs.rmSync(this.file(id), { force: true }); forgetIn(this.root, path.join('chats', `${id}.dat`));
    return true;
  }
  clear() { for (const id of [...this.all.keys()]) this.remove(id); }
  exportText(lang = 'pt') {
    const en = lang === 'en', when = (t) => new Date(t).toLocaleString(en ? 'en-GB' : 'pt-PT');
    const who = { user: en ? 'You' : 'Tu', assistant: 'OpenSkydive' };
    return this.sorted().map((c) => `# ${c.title}\r\n${when(c.at)}\r\n\r\n${c.lines.filter((l) => who[l.kind]).map((l) => `${who[l.kind]}: ${l.text}`).join('\r\n\r\n')}\r\n`).join('\r\n----------\r\n\r\n');
  }
}
// O que a IA volta a ler quando se reabre uma conversa.
function toHistory(chat) {
  const out = [];
  let did = [];
  for (const l of chat.lines) {
    if (l.kind === 'action') did.push(l.label);
    else if (l.kind === 'user') { did = []; out.push({ role: 'user', text: l.text }); }
    else if (l.kind === 'assistant') { out.push({ role: 'assistant', text: l.text + (did.length ? ` [${did.join('; ')}]` : '') }); did = []; }
  }
  return out;
}
module.exports = { Chats, toHistory };
