'use strict';
const fs = require('node:fs');
const path = require('node:path');
// Pequeno ficheiro cifrado com a conta do Windows.
class Store {
  constructor(dir, name, safeStorage, empty) {
    this.file = path.join(dir, `${name}.dat`); this.safe = safeStorage; this.data = empty;
    try { this.data = JSON.parse(this.safe.decryptString(fs.readFileSync(this.file))); } catch {}
  }
  save() {
    if (!this.safe.isEncryptionAvailable()) throw new Error('Windows could not encrypt the file');
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, this.safe.encryptString(JSON.stringify(this.data)));
    fs.renameSync(`${this.file}.tmp`, this.file);
  }
}
module.exports = { Store };
