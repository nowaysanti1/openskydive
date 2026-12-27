'use strict';
// Cofre das contas deste PC. Cada conta tem uma chave aleatória que cifra tudo o que é dela; essa chave só se abre com a palavra-passe ou com o código de recuperação.
// A palavra-passe nunca é guardada, nem escrita em registos. Sem ela e sem o código, ninguém abre o cofre: nem a app.
const crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path');
const { writeAtomic } = require('./atomic');
const MAX = 5, KDF = { N: 2 ** 17, r: 8, p: 1 }, WAITS = [0, 0, 0, 5, 15, 30, 60, 300]; // segundos de espera depois de cada engano seguido
const fail = (code, more = {}) => Object.assign(new Error(code), { code, ...more });

const seal = (key, data, aad) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(aad)); return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()]); };
const open = (key, box, aad) => { if (box.length < 28) throw fail('bad'); const d = crypto.createDecipheriv('aes-256-gcm', key, box.subarray(0, 12), { authTagLength: 16 }); d.setAAD(Buffer.from(aad)); d.setAuthTag(box.subarray(-16)); return Buffer.concat([d.update(box.subarray(12, -16)), d.final()]); };
// Lento e com muita memória de propósito: quem roubar o ficheiro não consegue experimentar palavras-passe depressa.
const derive = (secret, salt, k = KDF) => new Promise((ok, no) => crypto.scrypt(Buffer.from(secret.normalize('NFKC')), salt, 32, { N: k.N, r: k.r, p: k.p, maxmem: 256 * k.N * k.r }, (e, x) => (e ? no(e) : ok(x))));
const sane = (k) => k && [2 ** 14, 2 ** 15, 2 ** 16, 2 ** 17, 2 ** 18].includes(k.N) && k.r === 8 && k.p === 1; // um ficheiro importado não escolhe quanto a app trabalha

// 24 letras e números sem os que se confundem (0/O, 1/I/L, U), 120 bits.
const ABC = '23456789ABCDEFGHJKMNPQRSTVWXYZ', newCode = () => { let s = ''; while (s.length < 25) { const b = crypto.randomBytes(1)[0]; if (b < 240) s += ABC[b % 30]; } return s.match(/.{5}/g).join('-'); };
const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[O0]/g, 'Q').replace(/[IL1]/g, 'J').replace(/U/g, 'V').slice(0, 40);

// Faz o papel do safeStorage do Windows, mas com a chave da conta: os outros ficheiros da app usam-no sem saberem.
function vaultSafe(key, id) {
  const aad = `sky-data|${id}`, mark = Buffer.from('SKY1');
  return { sealed: true, isEncryptionAvailable: () => true, encryptString: (s) => Buffer.concat([mark, seal(key, Buffer.from(String(s)), aad)]), decryptString: (b) => { b = Buffer.from(b); if (!b.subarray(0, 4).equals(mark)) throw fail('bad'); return open(key, b.subarray(4), aad).toString('utf8'); } };
}
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,29}$/u, EMAIL = /^[^\s@<>"(),:;[\]\\]{1,64}@[a-z0-9](?:[a-z0-9.-]{0,60})\.[a-z]{2,24}$/i;
function badPassword(p, { name = '', gmail = '' } = {}) {
  if (typeof p !== 'string' || p.length < 10) return 'short'; if (p.length > 200) return 'long';
  const low = p.toLowerCase(), own = [name, gmail.split('@')[0]].filter((x) => x.length > 3).map((x) => x.toLowerCase());
  return new Set(low).size < 5 || own.some((x) => low.replace(x, '').length < 5) || /^(?:password|palavrapasse|palavra-passe|qwerty(?:uiop)?|1234567890|0123456789|openskydive)\d*[!.]?$/.test(low) ? 'weak' : null;
}

class Accounts {
  constructor({ dir, safe, now = Date.now, kdf = KDF }) { Object.assign(this, { root: path.join(dir, 'accounts'), safe, now, kdf }); this.file = path.join(this.root, 'accounts.json'); this.busy = Promise.resolve(); this.load(); }
  load() {
    this.all = []; this.broken = false;
    for (const f of [this.file, `${this.file}.bak`]) try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j.v > 1) throw fail('newer'); if (!Array.isArray(j.accounts)) throw fail('bad'); this.all = j.accounts.filter((a) => /^[0-9a-f]{16}$/.test(a.id) && a.pass && a.code); this.broken = f !== this.file; break; } catch (e) { if (e.code === 'newer') throw e; }
    // Cada pasta tem uma cópia das suas fechaduras: mesmo sem a lista, a conta continua a abrir com a palavra-passe.
    let dirs = []; try { dirs = fs.readdirSync(this.root).filter((d) => /^[0-9a-f]{16}$/.test(d)); } catch {}
    this.orphans = [];
    for (const id of dirs) if (!this.get(id)) try { const a = JSON.parse(fs.readFileSync(path.join(this.dir(id), 'key.json'), 'utf8')); if (a.id !== id || !a.pass || !a.code) throw fail('bad'); this.all.push(a); this.broken = true; } catch { if (!fs.existsSync(path.join(this.dir(id), 'key.json'))) this.orphans.push(this.dir(id)); } // só o que ficou mesmo sem fechaduras: apagado, ou nunca acabado
  }
  save() { fs.mkdirSync(this.root, { recursive: true }); writeAtomic(this.file, JSON.stringify({ v: 1, accounts: this.all }, null, 1), { keep: true }); for (const a of this.all) this.spare(a); }
  spare(a) { const { keep, fails, until, auto, last, ...rest } = a, f = path.join(this.dir(a.id), 'key.json'), s = JSON.stringify(rest); try { if (fs.readFileSync(f, 'utf8') === s) return; } catch {} if (fs.existsSync(this.dir(a.id))) writeAtomic(f, s); }
  dir(id) { return path.join(this.root, id); }
  get(id) { return this.all.find((a) => a.id === id) || null; }
  // Uma coisa de cada vez: duas janelas a tentar não fazem o dobro das tentativas.
  one(fn) { const p = this.busy.then(fn, fn); this.busy = p.catch(() => {}); return p; }
  // Nome, email e contas ligadas, cifrados pelo Windows. (Chama-se gmail por dentro para a 1.22.0 continuar a abrir.)
  label(a) { try { const w = JSON.parse(this.safe.decryptString(Buffer.from(a.who, 'base64'))); return { name: String(w.name || ''), gmail: String(w.gmail || ''), links: Array.isArray(w.links) ? w.links : [] }; } catch { return { name: '', gmail: '', links: [] }; } }
  view() { return this.all.map((a, i) => { const { name, gmail, links } = this.label(a); return { id: a.id, name, email: gmail, n: i + 1, auto: !!(a.auto && a.keep), nopass: !!a.nopass, links: links.map((l) => ({ provider: l.provider, label: l.label })), wait: Math.max(0, Math.ceil(((a.until || 0) - this.now()) / 1000)) }; }); }
  who(name, gmail, links = []) { return this.safe.encryptString(JSON.stringify({ name, gmail, links })).toString('base64'); }
  // Contas que entram com um clique. Na página de entrada não se mostra o nome, só um bocadinho do email, e a última usada vem primeiro.
  autos() { return this.all.filter((a) => a.auto && a.keep).sort((a, b) => (b.last || 0) - (a.last || 0)).map((a) => ({ id: a.id, hint: this.label(a).gmail.replace(/^(.).*@/, '$1•••@') || `#${this.all.indexOf(a) + 1}` })); }
  byLink(provider, id) { return this.all.find((a) => this.label(a).links.some((l) => l.provider === provider && l.id === id)) || null; }
  // Todas as que podem ser deste email. Se o Windows já não souber ler os nomes, experimentam-se essas também.
  byEmail(email) { email = String(email || '').trim().toLowerCase(); return email ? this.all.filter((a) => { const g = this.label(a).gmail; return !g || g === email; }) : []; }
  // A chave só fica neste PC se for precisa: para o login automático, ou para entrar com o Google ou o GitHub.
  settle(a, key, auto) { if (auto !== undefined) a.auto = auto === true; a.last = this.now(); if ((a.auto || this.label(a).links.length) && this.safe.isEncryptionAvailable()) { a.keep = this.safe.encryptString(key.toString('base64')).toString('base64'); this.save(); } else { const had = !!a.keep; delete a.keep; this.save(); if (had) this.dropOld(); } }
  device(id) { const a = this.get(id); if (!a?.keep) return null; try { const key = Buffer.from(this.safe.decryptString(Buffer.from(a.keep, 'base64')), 'base64'); return key.length === 32 ? { a, key } : null; } catch { return null; } }
  enterAuto(id) { const d = this.device(id); if (!d || !d.a.auto) throw fail('noauto'); this.settle(d.a, d.key); return { id, key: d.key }; }
  // O Google ou o GitHub só dizem quem é. Quem abre o cofre é a chave guardada neste PC.
  enterLink({ provider, id }) { const a = this.byLink(provider, id); if (!a) return null; const d = this.device(a.id); if (!d) throw fail('nokey'); this.settle(a, d.key); return { id: a.id, key: d.key }; }
  link(id, key, who) { const a = this.get(id); if (!a) throw fail('gone'); const other = this.byLink(who.provider, who.id); if (other && other !== a) throw fail('linktaken'); const l = this.label(a), old = a.who; a.who = this.who(l.name, l.gmail, [...l.links.filter((x) => x.provider !== who.provider), { provider: who.provider, id: who.id, label: String(who.email || who.name || '').slice(0, 90) }]); try { this.settle(a, key); } catch (e) { a.who = old; throw e; } }
  unlink(id, key, provider) { const a = this.get(id); if (!a) throw fail('gone'); const l = this.label(a), rest = l.links.filter((x) => x.provider !== provider); if (a.nopass && !rest.length) throw fail('lastlink'); a.who = this.who(l.name, l.gmail, rest); this.settle(a, key); this.dropOld(); }
  async wrap(id, key, secret, kind) { const salt = crypto.randomBytes(16); return { ...this.kdf, salt: salt.toString('base64'), box: seal(await derive(secret, salt, this.kdf), key, `sky-key|${id}|${kind}`).toString('base64') }; }
  async unwrap(a, secret, kind) { const w = a[kind]; if (!sane(w) && w.N !== this.kdf.N) throw fail('bad'); const k = await derive(secret, Buffer.from(w.salt, 'base64'), w); try { return open(k, Buffer.from(w.box, 'base64'), `sky-key|${a.id}|${kind}`); } catch { return null; } }
  check({ name, email, password }, skip = null) {
    name = String(name || '').trim(); const gmail = String(email || '').trim().toLowerCase();
    if (!NAME.test(name)) throw fail('name'); if (gmail.length > 90 || !EMAIL.test(gmail)) throw fail('email');
    if (this.all.some((a) => a.id !== skip && this.label(a).gmail === gmail)) throw fail('mailtaken');
    if (this.all.some((a) => a.id !== skip && this.label(a).name.toLowerCase() === name.toLowerCase())) throw fail('taken');
    if (password !== undefined) { const b = badPassword(password, { name, gmail }); if (b) throw fail(b); }
    return { name, gmail };
  }
  // fill(dir, safe): põe lá os dados. Só passa a existir se correr tudo bem até ao fim.
  // Sem palavra-passe (só com o Google ou o GitHub): fecha-se com uma ao calhas que ninguém sabe, e o código de recuperação continua a abrir.
  create(o, fill = async () => {}) {
    return this.one(async () => {
      if (this.all.length >= MAX) throw fail('full'); if (!this.safe.isEncryptionAvailable()) throw fail('encryption');
      if (o.link && this.byLink(o.link.provider, o.link.id)) throw fail('linktaken'); const nopass = !!o.link && !o.password, password = nopass ? crypto.randomBytes(32).toString('base64') : String(o.password ?? ''), { name, gmail } = this.check({ ...o, password }), id = crypto.randomBytes(8).toString('hex'), key = crypto.randomBytes(32), code = newCode(), dir = this.dir(id);
      try {
        fs.mkdirSync(dir, { recursive: true });
        const a = { id, who: this.who(name, gmail, o.link ? [{ provider: o.link.provider, id: o.link.id, label: String(o.link.email || o.link.name || '').slice(0, 90) }] : []), at: this.now(), ...(nopass ? { nopass: true } : {}), pass: await this.wrap(id, key, password, 'pass'), code: await this.wrap(id, key, cleanCode(code), 'code') };
        await fill(dir, vaultSafe(key, id));
        if (!(await this.unwrap(a, password, 'pass'))?.equals(key) || !(await this.unwrap(a, cleanCode(code), 'code'))?.equals(key)) throw fail('bad'); // confirma que abre mesmo, antes de confiar
        this.all.push(a); try { this.settle(a, key, o.auto === true); } catch (e) { this.all.pop(); throw e; }
      } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
      return { id, code, key };
    });
  }
  async attempt(id, secret, kind) {
    const a = this.get(id); if (!a) throw fail('gone');
    const wait = Math.ceil(((a.until || 0) - this.now()) / 1000); if (wait > 0) throw fail('wait', { wait });
    // Conta como falhada antes de experimentar: fechar a app a meio não dá tentativas de graça.
    a.fails = (a.fails || 0) + 1; const s = WAITS[Math.min(a.fails, WAITS.length - 1)]; a.until = this.now() + s * 1000; this.save();
    const key = await this.unwrap(a, secret, kind); if (!key) throw fail('wrong', { wait: s });
    a.fails = 0; a.until = 0; this.save(); return { a, key };
  }
  unlock(id, password, auto) { return this.one(async () => { const { a, key } = await this.attempt(id, String(password || '').slice(0, 200), 'pass'); this.settle(a, key, auto); return { id, key }; }); }
  // O Windows deixou de saber ler o nome (perfil novo, por exemplo): a conta abriu, por isso volta a escrever-se.
  mend(a, email) { const g = String(email).trim().toLowerCase(); if (!this.label(a).gmail && EMAIL.test(g)) { a.who = this.who(`Conta ${this.all.indexOf(a) + 1}`, g); this.save(); } }
  async login(email, password, auto) {
    const list = this.byEmail(email), able = list.filter((a) => !a.nopass); if (list.length && !able.length) throw fail('nopass');
    if (!able.length) { await derive(String(password || '').slice(0, 200), Buffer.alloc(16), this.kdf); throw fail('wrong', { wait: 0 }); } // demora o mesmo com um email que não existe
    let last; for (const a of able) try { const r = await this.unlock(a.id, password, auto); this.mend(a, email); return r; } catch (e) { if (!['wrong', 'wait'].includes(e.code)) throw e; last = e; } throw last;
  }
  async recoverBy(email, code, password, auto) { const list = this.byEmail(email); if (!list.length) throw fail('wrong', { wait: 0 }); let last; for (const a of list) try { const r = await this.recover(a.id, code, password); this.settle(a, r.key, auto); this.mend(a, email); return r; } catch (e) { if (!['wrong', 'wait'].includes(e.code)) throw e; last = e; } throw last; }
  // Com o código escolhe-se uma palavra-passe nova, e o código usado deixa de servir.
  recover(id, code, password) {
    return this.one(async () => {
      const a0 = this.get(id); if (!a0) throw fail('gone'); const b = badPassword(password, this.label(a0)); if (b) throw fail(b);
      const { a, key } = await this.attempt(id, cleanCode(code), 'code'); return { id, key, code: await this.rekey(a, key, password) };
    });
  }
  async rekey(a, key, password) { const code = newCode(), pass = await this.wrap(a.id, key, password, 'pass'), rec = await this.wrap(a.id, key, cleanCode(code), 'code'), old = { ...a }; Object.assign(a, { pass, code: rec }); delete a.nopass; try { this.save(); } catch (e) { Object.assign(a, old); throw e; } this.dropOld(); return code; }
  dropOld() { fs.rmSync(`${this.file}.bak`, { force: true }); try { fs.copyFileSync(this.file, `${this.file}.bak`); } catch {} } // a cópia anterior ainda abria com a palavra-passe antiga: passa a ser igual à nova
  change(id, password, next) { return this.one(async () => { const b = badPassword(next, this.label(this.get(id) || {})); if (b) throw fail(b); const { a, key } = await this.prove(id, password); return { id, key, code: await this.rekey(a, key, next) }; }); }
  // Provar que é a pessoa: a palavra-passe ou, numa conta que não a tem, o código de recuperação.
  prove(id, secret) { return this.get(id)?.nopass ? this.attempt(id, cleanCode(secret), 'code') : this.attempt(id, String(secret || '').slice(0, 200), 'pass'); }
  edit(id, o) { const a = this.get(id); if (!a) throw fail('gone'); const { name, gmail } = this.check(o, id); a.who = this.who(name, gmail, this.label(a).links); this.save(); }
  verify(id, password) { return this.one(async () => { const r = await this.prove(id, password); return !!r.key; }); }
  // Sai da lista e perde a cópia das fechaduras. A pasta vai para a Reciclagem quando a app voltar a abrir, já sem ninguém a escrever nela.
  forget(id) { const i = this.all.findIndex((a) => a.id === id); if (i < 0) return null; const [a] = this.all.splice(i, 1); try { this.save(); } catch (e) { this.all.splice(i, 0, a); throw e; } fs.rmSync(path.join(this.dir(id), 'key.json'), { force: true }); this.dropOld(); return this.dir(id); }
}
module.exports = { Accounts, vaultSafe, seal, open, derive, sane, newCode, cleanCode, badPassword, MAX, KDF };
