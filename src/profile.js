'use strict';
// De quem são os dados que a app vai abrir: os deste PC, como sempre, ou os de uma conta, que só abrem com a palavra-passe dela.
const fs = require('node:fs'), path = require('node:path');
const { Accounts, vaultSafe } = require('./vault'), { prepare, dataFiles } = require('./saves'), { writeAtomic } = require('./atomic');
// Passa os dados deste PC para o cofre. Não apaga os de origem. Devolve quantos ficheiros já não se conseguiam ler.
function carry(from, fromSafe, to, toSafe, files = dataFiles(from)) {
  let bad = 0; const text = (f) => fromSafe.decryptString(fs.readFileSync(path.join(from, f))), put = (f, s) => { fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true }); writeAtomic(path.join(to, f), toSafe.encryptString(s)); if (toSafe.decryptString(fs.readFileSync(path.join(to, f))) !== s) throw Object.assign(new Error('copy'), { code: 'copy' }); };
  const again = (v) => toSafe.encryptString(fromSafe.decryptString(Buffer.from(v, 'base64'))).toString('base64');
  for (const f of files) {
    if (/^config\./.test(f)) {
      const raw = fs.readFileSync(path.join(from, f)); let c; try { c = JSON.parse(f.endsWith('.dat') ? fromSafe.decryptString(raw) : raw.toString('utf8')); } catch { bad++; continue; }
      for (const k of Object.keys(c.keys || {})) try { c.keys[k] = again(c.keys[k]); } catch { delete c.keys[k]; bad++; }
      for (const m of c.mcp || []) if (m.secret) try { m.secret = again(m.secret); } catch { delete m.secret; bad++; }
      put('config.dat', JSON.stringify(c));
    } else if (/^background\./.test(f)) { try { put('background.dat', f.endsWith('.dat') ? text(f) : fs.readFileSync(path.join(from, f)).toString('base64')); } catch (e) { if (e.code) throw e; bad++; } }
    else { let s; try { s = text(f); } catch { bad++; continue; } put(f, s); }
  }
  return bad;
}
// Só os dados que passam para a conta: o modo deus é do PC, não da pessoa.
const own = (dir) => dataFiles(dir).filter((f) => !/^admin\./.test(f));
// gate(accounts): mostra a página de entrada, sempre, e devolve { id, key }, ou null se a fecharam.
async function openProfile({ root, safe, version, gate, trash = async () => {}, kdf }) {
  const accounts = new Accounts({ dir: root, safe, ...(kdf ? { kdf } : {}) });
  for (const d of accounts.orphans) await trash(d).catch(() => {}); // contas apagadas, ou que não chegaram a ser criadas
  const who = await gate(accounts); if (!who?.id || !who.key) return null;
  const { id, key } = who, dir = accounts.dir(id);
  return { accounts, id, key, dir, safe: vaultSafe(key, id), root, outer: safe, backup: prepare(dir, version) };
}
module.exports = { openProfile, carry, own };
