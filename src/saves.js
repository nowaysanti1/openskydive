'use strict';
// Os dados da pessoa têm um número de formato. Antes de uma versão nova lhes mexer, guarda-se uma cópia; se alguma coisa falhar, volta tudo ao que estava.
const fs = require('node:fs'), path = require('node:path');
const { writeAtomic } = require('./atomic');
const FORMAT = 1, KEEP = 3, FILES = /^(?:config\.(?:json|dat)|(?:memory|notes|timers|reminders|voices|admin)\.dat|background\.(?:jpg|dat))$/;
const STEPS = {}; // formato antigo -> função(pasta) que o passa ao seguinte
const fail = (code) => Object.assign(new Error(code), { code });
const dataFiles = (dir) => { const out = []; for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (FILES.test(f)) out.push(f); const c = path.join(dir, 'chats'); if (fs.existsSync(c)) for (const f of fs.readdirSync(c)) if (/^[0-9a-f]{16}\.dat$/.test(f)) out.push(path.join('chats', f)); return out; };
const read = (dir) => { try { const j = JSON.parse(fs.readFileSync(path.join(dir, 'save.json'), 'utf8')); return { format: Number.isInteger(j.format) ? j.format : 1, app: String(j.app || '') }; } catch { return null; } };
const copyAll = (from, to, files) => { for (const f of files) { fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true }); fs.copyFileSync(path.join(from, f), path.join(to, f)); if (fs.statSync(path.join(from, f)).size !== fs.statSync(path.join(to, f)).size) throw fail('copy'); } };
const list = (dir) => { try { return fs.readdirSync(path.join(dir, 'backups')).filter((f) => /^\d{13}-[\w.]+$/.test(f)).sort(); } catch { return []; } };
function backup(dir, label, now = Date.now()) {
  const files = dataFiles(dir); if (!files.length) return null;
  const name = `${String(now).padStart(13, '0')}-${String(label || 'antes').replace(/[^\w.]/g, '') || 'antes'}`, tmp = path.join(dir, 'backups', `_${name}`), to = path.join(dir, 'backups', name);
  try { copyAll(dir, tmp, files); fs.renameSync(tmp, to); } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e; } // só conta como cópia se ficou completa
  for (const old of list(dir).slice(0, -KEEP)) fs.rmSync(path.join(dir, 'backups', old), { recursive: true, force: true });
  return to;
}
function restore(dir, from) { const files = dataFiles(from); if (!files.length) throw fail('empty'); for (const f of files) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeAtomic(path.join(dir, f), fs.readFileSync(path.join(from, f))); } for (const f of dataFiles(dir)) if (!files.includes(f)) fs.rmSync(path.join(dir, f), { force: true }); }
// Chama-se antes de abrir os dados. Devolve o que fez, para se poder contar à pessoa.
function prepare(dir, app, { steps = STEPS, format = FORMAT, now = Date.now() } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const was = read(dir), stamp = () => writeAtomic(path.join(dir, 'save.json'), JSON.stringify({ format, app }));
  if (was && was.format > format) throw fail('newer'); // dados de uma versão mais recente: esta não lhes toca
  if (was && was.app === app && was.format === format) return { copy: null };
  let copy; try { copy = backup(dir, was?.app || 'antes', now); } catch (e) { if ((was?.format || 1) === format) return { copy: null, failed: e.code || 'copy' }; throw e; } // sem cópia não se muda o formato
  try { for (let f = was?.format || 1; f < format; f++) steps[f](dir); stamp(); } catch (e) { if (copy) restore(dir, copy); throw Object.assign(fail('migrate'), { cause: e }); }
  return { copy, from: was?.app || '' };
}
// O que a pessoa apaga também sai das cópias.
function forgetIn(dir, file) { for (const b of list(dir)) fs.rmSync(path.join(dir, 'backups', b, file), { recursive: true, force: true }); for (const x of ['bak', 'broken']) fs.rmSync(path.join(dir, `${file}.${x}`), { force: true }); }
module.exports = { prepare, backup, restore, list, dataFiles, forgetIn, FORMAT };
