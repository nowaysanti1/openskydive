'use strict';
// Gravar sem nunca ficar com um ficheiro a meio: escreve ao lado, garante que chegou ao disco e só depois troca. keep: guarda o anterior em .bak.
const fs = require('node:fs');
function writeAtomic(file, data, { keep = false } = {}) {
  const tmp = `${file}.tmp`; let fd;
  try { fd = fs.openSync(tmp, 'w'); fs.writeFileSync(fd, data); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined; } catch (e) { if (fd !== undefined) try { fs.closeSync(fd); } catch {} fs.rmSync(tmp, { force: true }); throw e; } // disco cheio: o que lá estava continua inteiro
  if (keep && fs.existsSync(file)) { fs.rmSync(`${file}.bak`, { force: true }); try { fs.linkSync(file, `${file}.bak`); } catch { fs.copyFileSync(file, `${file}.bak`); } }
  fs.renameSync(tmp, file);
}
// parse rebenta se o ficheiro estiver estragado: nesse caso usa o anterior e guarda o estragado ao lado, em vez de o perder. null: não há nenhum.
function readSafe(file, parse) {
  let broken = false;
  for (const f of [file, `${file}.bak`]) { let raw; try { raw = fs.readFileSync(f); } catch { continue; } try { return { value: parse(raw), restored: broken || f !== file }; } catch { if (f === file) { broken = true; try { fs.copyFileSync(f, `${file}.broken`); } catch {} } } }
  return broken ? { value: null, restored: false, broken: true } : null;
}
module.exports = { writeAtomic, readSafe };
