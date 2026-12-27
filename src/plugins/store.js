'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { writeAtomic, readSafe } = require('../atomic'), { forgetIn } = require('../saves');
// Pequeno ficheiro cifrado com a conta do Windows.
class Store {
  constructor(dir, name, safeStorage, empty) {
    this.file = path.join(dir, `${name}.dat`); this.safe = safeStorage; this.data = empty;
    this.dir = dir; const got = readSafe(this.file, (b) => JSON.parse(this.safe.decryptString(b))); if (got && !got.broken) this.data = got.value;
  }
  save() {
    if (!this.safe.isEncryptionAvailable()) throw new Error('Windows could not encrypt the file');
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    writeAtomic(this.file, this.safe.encryptString(JSON.stringify(this.data)), { keep: true });
  }
  // Depois de a pessoa apagar alguma coisa: também sai das cópias.
  forget() { this.save(); forgetIn(this.dir, path.basename(this.file)); }
}
module.exports = { Store };
